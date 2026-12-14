// Write the three account emails × three langs as .html files for visual QA.
// Usage: bun run scripts/preview-emails.ts <outdir>
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { exportReadyEmail } from "../server/account/export-mail.js";
import { renderOtpEmail } from "../server/auth/email.js";
import { renderInvitationEmail } from "../server/auth/invitation-email.js";
import type { AuthLocale } from "../server/auth/locale.js";

const LOCALES: AuthLocale[] = ["es", "en", "pt"];
const OTP = "482913";
const MAGIC = "https://futuros.xyz/api/auth/magic-link/verify?token=preview&callbackURL=%2Flogin";
const EXPIRES = "2026-11-01T12:00:00.000Z";
const EXPORT_ONE = ["https://futuros.xyz/api/account/export/download?t=one"];
const EXPORT_THREE = [
  "https://futuros.xyz/api/account/export/download?t=p1",
  "https://futuros.xyz/api/account/export/download?t=p2",
  "https://futuros.xyz/api/account/export/download?t=p3",
];

function main(): void {
  const outDir = process.argv[2];
  if (!outDir) {
    console.error("Usage: bun run scripts/preview-emails.ts <outdir>");
    process.exit(1);
  }
  mkdirSync(outDir, { recursive: true });
  const written: string[] = [];
  for (const lang of LOCALES) {
    const otp = renderOtpEmail({ otp: OTP, magicUrl: MAGIC, locale: lang });
    const otpPath = join(outDir, `otp-${lang}.html`);
    writeFileSync(otpPath, otp.html);
    written.push(otpPath);

    // Sample both shapes across langs: ES gets 1 part, EN/PT get 3.
    const links = lang === "es" ? EXPORT_ONE : EXPORT_THREE;
    const exp = exportReadyEmail(lang, { links, expiresAt: EXPIRES });
    const expPath = join(outDir, `export-${lang}.html`);
    writeFileSync(expPath, exp.html);
    written.push(expPath);

    const inv = renderInvitationEmail(lang, {
      inviterName: "Ana",
      orgName: "Ministerio X",
      url: "https://futuros.xyz/invite/preview",
      role: "member",
      expiresDays: 7,
    });
    const invPath = join(outDir, `invitation-${lang}.html`);
    writeFileSync(invPath, inv.html);
    written.push(invPath);
  }
  console.log(`Wrote ${written.length} preview files to ${outDir}`);
  for (const p of written) console.log(p);
}

main();
