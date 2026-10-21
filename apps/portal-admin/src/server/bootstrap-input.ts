export type BootstrapAnswers={email:string;name:string;password:string};
export function parseBootstrapInput(raw:string):BootstrapAnswers{const lines=raw.replace(/\r/g,"").split("\n");return {email:(lines[0]||"").trim().toLowerCase(),name:(lines[1]||"").trim(),password:(lines[2]||"").trim()}}
