// Escape karakter spesial regex supaya input pencarian user dianggap teks biasa
// (mencegah regex berbahaya / ReDoS dari query ?search=).
export function escapeRegex(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
