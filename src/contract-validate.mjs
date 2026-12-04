import {readFileSync} from 'node:fs';
import {isDeepStrictEqual} from 'node:util';

const schemaDirectory = new URL('../contracts/v1/', import.meta.url);
const contracts = new Set([
  'activity', 'candidate', 'decision', 'event', 'extension-manifest',
  'opportunity', 'prep-request', 'proposal',
  'planning-kit', 'project-provision-request', 'command-io',
  'portfolio-evidence', 'portfolio-experience-candidate', 'portfolio-tool',
]);
const documents = new Map();
const validators = new Map();
const referenceValidators = new Map();
const referencesInProgress = new Set();
const keywords = new Set([
  '$schema', '$id', '$defs', '$ref', 'description',
  'type', 'const', 'enum', 'properties', 'required', 'additionalProperties',
  'items', 'minItems', 'maxItems', 'uniqueItems', 'minLength', 'maxLength',
  'minimum', 'maximum', 'pattern', 'format', 'allOf', 'anyOf', 'oneOf',
  'if', 'then', 'else', 'not',
]);

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const types = {
  object: isObject,
  array: Array.isArray,
  string: value => typeof value === 'string',
  number: Number.isFinite,
  integer: Number.isInteger,
  boolean: value => typeof value === 'boolean',
  null: value => value === null,
};

function validDate(value) {
  const parts = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(value);
  if (!parts) return false;
  const [year, month, day] = parts.slice(1).map(Number);
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const monthDays = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return month >= 1 && month <= 12 && day >= 1 && day <= monthDays[month - 1];
}

function validTimestamp(value) {
  const parts = /^(\d{4}-\d{2}-\d{2})T((?:[01]\d|2[0-3]):[0-5]\d):([0-5]\d|60)(?:\.\d+)?(Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/iu.exec(value);
  if (!parts || !validDate(parts[1])) return false;
  if (parts[3] !== '60') return true;

  // A leap second labels the end of a UTC day, even with a local offset.
  const precedingSecond = new Date(parts[1] + 'T' + parts[2] + ':59' + parts[4]);
  return precedingSecond.getUTCHours() === 23 && precedingSecond.getUTCMinutes() === 59;
}

const escapedByte = '%[0-9a-fA-F]{2}';
const nameChar = "(?:[A-Za-z0-9._~!$&'()*+,;=-]|" + escapedByte + ')';
const pathChar = "(?:[A-Za-z0-9._~!$&'()*+,;=:@-]|" + escapedByte + ')';
const webAuthority = new RegExp('^(?:(?:' + nameChar + '|:)*@)?(?:' + nameChar
  + '+|\\[[0-9a-fA-F:.]+\\])(?::[0-9]*)?$','u');
const webTail = new RegExp('^(?:/(?:' + pathChar + '|/)*)?(?:\\?(?:' + pathChar
  + '|[/?])*)?(?:#(?:' + pathChar + '|[/?])*)?$','u');

function validWebUri(value) {
  const parts = /^https?:\/\/([^/?#]+)(.*)$/u.exec(value);
  return parts !== null && webAuthority.test(parts[1]) && webTail.test(parts[2]) && URL.canParse(value);
}

const formats = {date: validDate, 'date-time': validTimestamp, uri: validWebUri};

function load(file) {
  if (!documents.has(file)) {
    const contents = readFileSync(new URL(file, schemaDirectory), 'utf8');
    documents.set(file, JSON.parse(contents));
  }
  return documents.get(file);
}

function reference(ref) {
  if (referenceValidators.has(ref)) return referenceValidators.get(ref);
  const match = /^\.\/([a-z-]+)\.schema\.json(?:#\/\$defs\/([A-Za-z0-9]+))?$/u.exec(ref);
  if (!match || (match[1] !== 'common' && !contracts.has(match[1]))) {
    throw new Error('Unsupported v1 schema reference: ' + ref);
  }
  if (referencesInProgress.has(ref)) throw new Error('Circular v1 schema reference: ' + ref);

  const document = load(match[1] + '.schema.json');
  const definitions = document.$defs;
  if (match[2] && (!definitions || !Object.hasOwn(definitions, match[2]))) {
    throw new Error('Missing v1 schema definition: ' + ref);
  }
  referencesInProgress.add(ref);
  try {
    const validate = compile(match[2] ? definitions[match[2]] : document);
    referenceValidators.set(ref, validate);
    return validate;
  } finally {
    referencesInProgress.delete(ref);
  }
}

// Each assertion applies only to the corresponding JSON type, unless the
// schema also declares a type. Unused keywords are rejected when loading v1.
function compile(schema) {
  if (typeof schema === 'boolean') return () => schema;
  for (const key of Object.keys(schema)) {
    if (!keywords.has(key)) throw new Error('Unsupported v1 schema keyword: ' + key);
  }
  if (schema.additionalProperties !== undefined && typeof schema.additionalProperties !== 'boolean') {
    throw new Error('Unsupported v1 schema: additionalProperties must be boolean');
  }
  const checks = [];
  if (schema.$ref) checks.push(reference(schema.$ref));
  if (schema.type) {
    const keys = Array.isArray(schema.type) ? schema.type : [schema.type];
    const tests = keys.map(key => {
      if (!Object.hasOwn(types, key)) throw new Error('Unsupported v1 schema type: ' + key);
      return types[key];
    });
    checks.push(value => tests.some(test => test(value)));
  }
  if (Object.hasOwn(schema, 'const')) {
    checks.push(value => isDeepStrictEqual(value, schema.const));
  }
  if (schema.enum) checks.push(value => schema.enum.some(item => isDeepStrictEqual(value, item)));

  const properties = schema.properties ?? {};
  const propertyChecks = Object.entries(properties).map(([key, child]) => [key, compile(child)]);
  if (schema.required || propertyChecks.length || schema.additionalProperties === false) {
    checks.push(value => !isObject(value) || (
      (schema.required ?? []).every(key => Object.hasOwn(value, key))
      && propertyChecks.every(([key, check]) => !Object.hasOwn(value, key) || check(value[key]))
      && (schema.additionalProperties !== false || Object.keys(value).every(key => Object.hasOwn(properties, key)))
    ));
  }
  if (Object.hasOwn(schema, 'items')) {
    const item = compile(schema.items);
    checks.push(value => !Array.isArray(value) || value.every(item));
  }
  if (schema.minItems !== undefined || schema.maxItems !== undefined) {
    checks.push(value => !Array.isArray(value) || (
      value.length >= (schema.minItems ?? 0) && value.length <= (schema.maxItems ?? Infinity)
    ));
  }
  if (schema.uniqueItems) {
    checks.push(value => !Array.isArray(value) || value.every((item, index) =>
      value.findIndex(other => isDeepStrictEqual(other, item)) === index));
  }
  if (schema.minimum !== undefined || schema.maximum !== undefined) {
    checks.push(value => typeof value !== 'number' || (
      value >= (schema.minimum ?? -Infinity) && value <= (schema.maximum ?? Infinity)
    ));
  }

  if (schema.minLength !== undefined || schema.maxLength !== undefined) {
    checks.push(value => {
      if (typeof value !== 'string') return true;
      const length = [...value].length;
      return length >= (schema.minLength ?? 0) && length <= (schema.maxLength ?? Infinity);
    });
  }
  if (schema.pattern !== undefined) {
    const expression = new RegExp(schema.pattern, 'u');
    checks.push(value => typeof value !== 'string' || expression.test(value));
  }
  if (schema.format !== undefined) {
    if (!Object.hasOwn(formats, schema.format)) throw new Error('Unsupported v1 schema format: ' + schema.format);
    const format = formats[schema.format];
    checks.push(value => typeof value !== 'string' || format(value));
  }

  if (schema.allOf) {
    const branches = schema.allOf.map(compile);
    checks.push(value => branches.every(check => check(value)));
  }
  if (schema.anyOf) {
    const branches = schema.anyOf.map(compile);
    checks.push(value => branches.some(check => check(value)));
  }
  if (schema.oneOf) {
    const branches = schema.oneOf.map(compile);
    checks.push(value => branches.filter(check => check(value)).length === 1);
  }
  if (Object.hasOwn(schema, 'not')) {
    const check = compile(schema.not);
    checks.push(value => !check(value));
  }
  if (Object.hasOwn(schema, 'if')) {
    const condition = compile(schema.if);
    const then = compile(schema.then ?? true);
    const otherwise = compile(schema.else ?? true);
    checks.push(value => (condition(value) ? then : otherwise)(value));
  }
  return value => checks.every(check => check(value));
}

/** Validate parsed JSON against a v1 writer schema. Consumers project fields separately. */
export function validateContract(name, payload) {
  if (!contracts.has(name)) throw new Error('Unknown v1 contract: ' + name);
  if (!validators.has(name)) validators.set(name, compile(load(name + '.schema.json')));
  return validators.get(name)(payload);
}
