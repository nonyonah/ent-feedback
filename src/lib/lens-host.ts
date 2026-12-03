/** The host's origin-checked visibility handshake, optionally carrying its Lens capability. */
export function lensHostVisibility(data:unknown){
 const value=typeof data==='object'&&data!==null?data as Record<string,unknown>:null;
 return {open:value?.open===true,lens:value?.lens===true};
}

/**
 * Capture needs all three: an embedded surface, a host loader that opted in with
 * `data-lens="on"`, and a workspace that enabled Lens. A workspace setting alone
 * would offer capture where the host can never start it.
 */
export function lensHostOffer(embedded:boolean,hostLens:boolean,lensAvailable:boolean){
 return embedded&&hostLens&&lensAvailable;
}
