export function getBotswanaContactNumbers(contacts = {}) {
  const raw = [contacts.phone, contacts.whatsapp].filter(Boolean).join(' · ');
  const candidates = raw.match(/(?:\+?267[\s().-]*)?\d{2}(?:[\s().-]*\d){6}/g) || [];
  const seen = new Set();
  const numbers = [];

  for (const candidate of candidates) {
    const digits = candidate.replace(/\D/g, '');
    const local = digits.startsWith('267') && digits.length === 11 ? digits.slice(3) : digits;
    if (!/^\d{8}$/.test(local) || seen.has(local)) continue;
    seen.add(local);
    numbers.push({
      local,
      display: `${local.slice(0, 2)} ${local.slice(2, 5)} ${local.slice(5)}`,
      e164: `+267${local}`,
      whatsapp: `267${local}`
    });
  }

  return numbers;
}
