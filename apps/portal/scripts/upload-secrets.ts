/** This authentication flow uses random opaque tokens, not an application signing secret.
 * Retained as an explicit no-op so existing deployment pipelines do not upload obsolete keys.
 */
let input = "";
for await (const chunk of process.stdin) input += chunk;
if (input.trim()) JSON.parse(input);
console.log("{}");
