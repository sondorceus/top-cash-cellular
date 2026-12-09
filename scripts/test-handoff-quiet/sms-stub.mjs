import { W } from "./state.mjs";
export async function notifyOwnerSms(body) { W.sms.push(body); return true; }
export function ownBlobStoreHost() { return null; }
