// Read-only blocking-state query shared by people and revalidation services.
export function requiresRevalidation(db,w,id){
 return !!db.prepare("SELECT 1 FROM revalidation_case WHERE workspace=? AND employee_id=? AND state='open'").get(w,id);
}
