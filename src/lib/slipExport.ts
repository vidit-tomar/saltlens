import type { LookupItemResult } from '../../shared/types.ts';
import type { TranslationDict } from '../i18n/useI18n.ts';
import type { KendraWithDistance } from './geo.ts';

function formatSaltsLabel(item: LookupItemResult): string {
  return item.normalized.salts
    .map((s) => `${s.canonicalSalt}${s.strength ? ` ${s.strength}` : ''}`)
    .join(' + ');
}

export function formatCounterSlipWhatsAppText(
  items: readonly LookupItemResult[],
  nearestKendra: KendraWithDistance | null,
  t: TranslationDict,
): string {
  const lines: string[] = [
    `*SaltLens — ${t.slip.title}*`,
    t.slip.subtitle,
    '',
  ];

  items.forEach((item, idx) => {
    const inn = formatSaltsLabel(item);
    const code = item.pmbiMatch
      ? `${t.slip.drugCode}: #${item.pmbiMatch.drugCode} (${item.pmbiMatch.genericName})`
      : t.slip.noPmbiCode;

    lines.push(
      `${idx + 1}. *${inn}* | ${item.normalized.releaseType} | ${item.normalized.dosageForm}`,
      `   • ${code}`,
    );
    if (item.normalized.isNti) {
      lines.push(`   • [!] ${t.report.ntiTitle}`);
    }
    if (item.cdscoBan.isBanned) {
      lines.push(`   • [!] ${t.report.cdscoTitle}`);
    }
  });

  if (nearestKendra) {
    lines.push(
      '',
      `*${t.slip.nearestKendra}:* ${nearestKendra.name} (${nearestKendra.kendra_code})`,
      `Phone: ${nearestKendra.phone} | PIN: ${nearestKendra.pin}`,
    );
  }

  lines.push(
    '',
    `*${t.slip.genuineTitle}:*`,
    `• ${t.slip.genuine1}`,
    `• ${t.slip.genuine2}`,
    `• ${t.slip.genuine3}`,
    `• ${t.slip.genuine4}`,
    '',
    t.report.rule65Banner,
  );

  return lines.join('\n');
}

export async function renderCounterSlipPngBlob(
  items: readonly LookupItemResult[],
  nearestKendra: KendraWithDistance | null,
  t: TranslationDict,
): Promise<Blob> {
  const width = 840;
  const rowHeight = 84;
  const headerHeight = 96;
  const footerHeight = 250 + (nearestKendra ? 56 : 0);
  const height = headerHeight + Math.max(1, items.length) * rowHeight + footerHeight;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context unavailable.');
  }

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);

  ctx.fillStyle = '#0F766E';
  ctx.fillRect(0, 0, width, headerHeight);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 28px system-ui, sans-serif';
  ctx.fillText(`SaltLens — ${t.slip.title}`, 28, 44);
  ctx.font = '15px system-ui, sans-serif';
  ctx.fillStyle = '#CCFBF1';
  ctx.fillText(t.app.badge, 28, 72);

  let y = headerHeight + 28;
  items.forEach((item, idx) => {
    ctx.fillStyle = '#F8FAFC';
    ctx.fillRect(24, y - 16, width - 48, rowHeight - 12);
    ctx.strokeStyle = '#E2E8F0';
    ctx.strokeRect(24, y - 16, width - 48, rowHeight - 12);

    const inn = formatSaltsLabel(item);
    ctx.fillStyle = '#0F172A';
    ctx.font = 'bold 17px system-ui, sans-serif';
    ctx.fillText(
      `${idx + 1}. ${inn}  [${item.normalized.releaseType} | ${item.normalized.dosageForm}]`,
      38,
      y + 8,
    );

    ctx.fillStyle = item.pmbiMatch ? '#0F766E' : '#64748B';
    ctx.font = '15px system-ui, sans-serif';
    const pmbiLine = item.pmbiMatch
      ? `${t.slip.drugCode}: #${item.pmbiMatch.drugCode} — ${item.pmbiMatch.genericName} (MRP ₹${item.pmbiMatch.mrpInr.toFixed(2)})`
      : t.slip.noPmbiCode;
    ctx.fillText(pmbiLine.slice(0, 88), 38, y + 36);

    y += rowHeight;
  });

  if (nearestKendra) {
    ctx.fillStyle = '#0F172A';
    ctx.font = 'bold 16px system-ui, sans-serif';
    ctx.fillText(
      `${t.slip.nearestKendra}: ${nearestKendra.kendra_code} — ${nearestKendra.name.slice(0, 48)}`,
      28,
      y + 18,
    );
    ctx.fillStyle = '#475569';
    ctx.font = '14px system-ui, sans-serif';
    ctx.fillText(`Tel: ${nearestKendra.phone} | PIN ${nearestKendra.pin}`, 28, y + 40);
    y += 56;
  }

  // Genuine counter checklist box
  ctx.fillStyle = '#F0FDFA';
  ctx.fillRect(24, y + 8, width - 48, 134);
  ctx.strokeStyle = '#99F6E4';
  ctx.strokeRect(24, y + 8, width - 48, 134);

  ctx.fillStyle = '#0F766E';
  ctx.font = 'bold 16px system-ui, sans-serif';
  ctx.fillText(t.slip.genuineTitle, 38, y + 34);

  ctx.fillStyle = '#1E293B';
  ctx.font = '14px system-ui, sans-serif';
  [t.slip.genuine1, t.slip.genuine2, t.slip.genuine3, t.slip.genuine4].forEach((line, i) => {
    ctx.fillText(`• ${line}`, 38, y + 60 + i * 21);
  });

  ctx.fillStyle = '#64748B';
  ctx.font = '12px system-ui, sans-serif';
  ctx.fillText(t.report.rule65Banner.slice(0, 108), 28, height - 42);
  if (t.report.rule65Banner.length > 108) {
    ctx.fillText(t.report.rule65Banner.slice(108, 216), 28, height - 24);
  }

  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error('Failed to export PNG counter slip.'));
        return;
      }
      resolve(blob);
    }, 'image/png');
  });
}
