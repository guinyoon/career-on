import { createHash } from "node:crypto";

export async function prepareMockApplication(page, application, options = {}) {
  if (options.submit) throw codedError("mock_submission_disabled");
  if (!page.url().startsWith("file:")) throw codedError("mock_file_origin_required");
  if (application?.fixtureOnly === false) throw codedError("mock_fixture_required");
  const mockDisclosure = page.getByText("실제 공모전 사이트가 아닙니다.", { exact: false });
  if (await mockDisclosure.count() !== 1) throw codedError("mock_disclosure_missing");
  const form = page.locator("form#form");
  if (await form.count() !== 1) throw codedError("form_not_unique");
  if (await form.locator('input[type="file"][required]').count() > 0) throw codedError("human_consent_required");

  const controls = await form.locator("input, textarea, select").evaluateAll((elements) => elements.map((element) => ({
    id: element.id,
    tag: element.tagName.toLowerCase(),
    type: element.getAttribute("type") ?? "",
    required: element.required,
    maxLength: element.maxLength,
    accept: element.getAttribute("accept") ?? "",
    maxBytes: element.getAttribute("data-max-bytes") ? Number(element.getAttribute("data-max-bytes")) : null,
    options: element instanceof HTMLSelectElement ? [...element.options].map((option) => option.textContent.trim()).filter(Boolean) : [],
  })));
  const fields = Array.isArray(application?.fields) ? application.fields : [];
  const byId = new Map(fields.map((field) => [field.id, field]));
  if (byId.size !== fields.length || fields.some((field) => typeof field.id !== "string" || typeof field.value !== "string")) {
    throw codedError("field_payload_invalid");
  }
  for (const control of controls) {
    if (["confirm", "consent-condition"].includes(control.id) || ["checkbox", "file"].includes(control.type)) continue;
    if (control.id.startsWith("case-")) continue;
    if (control.id === "city") continue;
    const field = byId.get(control.id);
    if (!field) {
      if (control.required) throw codedError("unmapped_required_form_field");
      continue;
    }
    if (control.tag !== "textarea" && control.tag !== "input") throw codedError("unsupported_form_control");
    if (field.maxLength !== undefined && field.maxLength !== control.maxLength) throw codedError("form_constraint_drift");
    if (field.required !== undefined && field.required !== control.required) throw codedError("form_constraint_drift");
    if (control.maxLength >= 0 && utf16Length(field.value) > control.maxLength) throw codedError("field_length_exceeded");
    if (control.required && !field.value.trim()) throw codedError("required_field_empty");
  }
  if (fields.some((field) => !controls.some((control) => control.id === field.id))) throw codedError("field_not_present_in_form");

  const caseRows = application?.cases?.rows ?? [];
  const maxRows = application?.cases?.maxRows;
  if (!Number.isInteger(maxRows) || maxRows < 0 || caseRows.length > maxRows) throw codedError("reference_case_limit_exceeded");
  const normalizedDescriptions = caseRows.map((row) => normalizeDescription(row.description));
  if (new Set(normalizedDescriptions).size !== normalizedDescriptions.length) throw codedError("duplicate_reference_description");
  for (const row of caseRows) {
    for (const key of ["name", "description", "source"]) {
      const value = row[key];
      const limit = application.cases.limits?.[key];
      if (typeof value !== "string" || !value.trim() || !Number.isInteger(limit) || utf16Length(value) > limit) {
        throw codedError("reference_case_field_invalid");
      }
    }
  }

  const cityControl = controls.find((control) => control.id === "city");
  const cityValue = application?.city?.value;
  if (!cityControl || cityControl.tag !== "select" || !application.city.options?.includes(cityValue) || !cityControl.options.includes(cityValue)) {
    throw codedError("city_option_mismatch");
  }
  const expectedFormShape = stableJson({
    controls: controls.map(({ id, tag, type, required, maxLength, accept, maxBytes, options }) => ({ id, tag, type, required, maxLength, accept, maxBytes, options })),
    caseRowsLimit: maxRows,
  });
  const fieldValues = fields.map(({ id, value }) => ({ id, value }));
  const payload = { city: cityValue, fields: fieldValues, cases: caseRows, expectedFormShape };
  const digest = createHash("sha256").update(stableJson(payload)).digest("hex");
  if (options.approvedDigest && options.approvedDigest !== digest) throw codedError("approved_payload_digest_mismatch");

  await page.locator("#city").selectOption({ label: cityValue });
  for (const field of fields) await page.locator(`#${cssEscape(field.id)}`).fill(field.value);
  const addButton = page.locator("#add");
  const currentRows = await page.locator("#cases fieldset").count();
  if (await addButton.count() !== 1 || currentRows > caseRows.length) throw codedError("reference_case_form_mismatch");
  for (let index = currentRows; index < caseRows.length; index += 1) {
    if (index + 1 > maxRows) throw codedError("reference_case_limit_exceeded");
    await addButton.click();
  }
  for (let index = 0; index < caseRows.length; index += 1) {
    const row = caseRows[index];
    const number = index + 1;
    await page.locator(`#case-${number}-name`).fill(row.name);
    await page.locator(`#case-${number}-description`).fill(row.description);
    await page.locator(`#case-${number}-source`).fill(row.source);
  }

  const readBack = {
    city: await page.locator("#city").inputValue(),
    fields: await Promise.all(fieldValues.map(async ({ id }) => ({ id, value: await page.locator(`#${cssEscape(id)}`).inputValue() }))),
    cases: await Promise.all(caseRows.map(async (_row, index) => {
      const number = index + 1;
      return {
        name: await page.locator(`#case-${number}-name`).inputValue(),
        description: await page.locator(`#case-${number}-description`).inputValue(),
        source: await page.locator(`#case-${number}-source`).inputValue(),
      };
    })),
  };
  if (stableJson(readBack) !== stableJson({ city: cityValue, fields: fieldValues, cases: caseRows })) throw codedError("form_readback_mismatch");
  const fileRequirements = controls.filter((control) => control.type === "file").map(({ id, required, accept, maxBytes }) => ({ id, required, accept, maxBytes }));
  return { status: "ready_for_human_review", digest, fieldCount: fields.length + 1 + caseRows.length * 3,
    fileRequirements, submitted: false };
}

export function utf16Length(value) {
  return value.length;
}

function normalizeDescription(value) {
  return String(value ?? "").normalize("NFKC").replace(/\s+/gu, "").toLocaleLowerCase("ko-KR");
}

function stableJson(value) {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stableJson(value[key])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

function cssEscape(value) {
  return globalThis.CSS?.escape ? CSS.escape(value) : value.replace(/[^a-zA-Z0-9_-]/gu, "\\$&");
}

function codedError(code) {
  return Object.assign(new Error(code), { code });
}
