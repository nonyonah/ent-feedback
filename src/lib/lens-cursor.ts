export const lensCursorPalette=['#1d4ed8','#6d28d9','#be185d','#b91c1c','#c2410c','#0f766e','#0369a1','#4d7c0f'] as const;

export function maskedLensEmail(email:string){
  const match=email.trim().match(/^([^@\s])[^@\s]*@([^@\s])[^@\s]*$/);
  return match?match[1]+'***@'+match[2]+'***':'***';
}

export function lensCursorIdentity(name:string|null,label:string|null,email:string|null,reporterKey:string|null){
  const suffix=/^[a-f0-9]{4}$/i.test(label??'')?label!:reporterKey?.slice(-4)??'0000';
  const clean=(name?.trim()||'Visitor '+suffix).slice(0,80).replace(/[^\s@]+@[^\s@]+/g,maskedLensEmail);
  return {label:clean,email:email?maskedLensEmail(email):null,color:lensCursorPalette[(parseInt(suffix,16)||0)%lensCursorPalette.length]};
}

export function lensBrowser(userAgent:string|null){
  if(!userAgent)return null;
  if(/Edg\//.test(userAgent))return 'Edge';
  if(/Firefox\//.test(userAgent))return 'Firefox';
  if(/Chrome\//.test(userAgent))return 'Chrome';
  if(/Safari\//.test(userAgent))return 'Safari';
  return 'Browser';
}
