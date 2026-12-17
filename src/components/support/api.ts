import { endpoint } from "@/lib/support/types";

export async function supportRequest<T>(query:string, data?:object, image?:File):Promise<T> {
  const form = new FormData();
  if (data) form.set("data", JSON.stringify(data));
  if (image) form.set("image", image, "capture");
  const response = await fetch(endpoint+query, {method:data?"POST":"GET",body:data?form:undefined, cache:"no-store", credentials:"same-origin"});
  if (response.status===401) window.dispatchEvent(new Event("workspace-expired"));
  const value = await response.json().catch(()=>null);
  if (!response.ok || !value) throw Error(value?.error || "Connexion interrompue. Réessayez.");
  return value;
}
export function explain(error:unknown) {
  return error instanceof Error && !/fetch|network/i.test(error.message) ? error.message : "Connexion interrompue. Réessayez.";
}

