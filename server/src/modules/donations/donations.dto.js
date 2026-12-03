const money = (value) => Number(value);

// Public confirmation of a new donation: what was recorded, never who gave
// it (no donor name, type or country).
export function toDonationReceiptDto(donation) {
  return {
    id: donation.id,
    amount: money(donation.amount),
    currency: 'EGP',
    channel: donation.channel,
    earmarkNeedType: donation.earmarkNeedType ?? null,
    earmarkCenter: donation.earmarkCenter
      ? { id: donation.earmarkCenter.id, name: donation.earmarkCenter.name }
      : null,
    createdAt: donation.createdAt.toISOString(),
  };
}

// Staff view (GET /donations): includes the donor's name when one was given.
export function toDonationDto(donation) {
  return {
    id: donation.id,
    sourceId: donation.sourceId ?? null,
    amount: money(donation.amount),
    currency: 'EGP',
    channel: donation.channel,
    donorType: donation.donorType,
    donorName: donation.donorName ?? null,
    anonymous: donation.donorName === null,
    country: donation.country,
    earmarkNeedType: donation.earmarkNeedType ?? null,
    earmarkCenter: donation.earmarkCenter ?? null,
    inKindDescription: donation.inKindDescription ?? null,
    createdAt: donation.createdAt.toISOString(),
  };
}
