/** Türkiye il / ilçe — turkiyeapi.dev (UTF-8), istemci tarafında önbelleklenir. */

export type TurkeyDistrict = { id: number; name: string };
export type TurkeyProvince = { id: number; name: string; districts: TurkeyDistrict[] };

let cache: TurkeyProvince[] | null = null;
let inflight: Promise<TurkeyProvince[]> | null = null;

export async function fetchTurkeyProvinces(): Promise<TurkeyProvince[]> {
  if (cache) return cache;
  if (inflight) return inflight;

  inflight = (async () => {
    const res = await fetch('https://turkiyeapi.dev/api/v1/provinces');
    if (!res.ok) throw new Error('İl listesi yüklenemedi.');
    const json: { data?: TurkeyProvince[] } = await res.json();
    const raw = json.data;
    if (!Array.isArray(raw)) throw new Error('Beklenmeyen API yanıtı.');
    cache = raw
      .map((p) => ({
        ...p,
        districts: [...(p.districts ?? [])].sort((a, b) =>
          a.name.localeCompare(b.name, 'tr', { sensitivity: 'accent' }),
        ),
      }))
      .sort((a, b) => a.name.localeCompare(b.name, 'tr', { sensitivity: 'accent' }));
    return cache;
  })();

  try {
    return await inflight;
  } finally {
    inflight = null;
  }
}

function normalizeTr(s: string): string {
  return s.trim().toLocaleLowerCase('tr-TR').replace(/\s+/g, ' ');
}

export function findProvinceByName(
  provinces: TurkeyProvince[],
  city: string,
): TurkeyProvince | undefined {
  const c = city.trim();
  if (!c) return undefined;
  const n = normalizeTr(c);
  return (
    provinces.find(
      (p) => p.name.localeCompare(c, 'tr', { sensitivity: 'accent' }) === 0,
    ) ?? provinces.find((p) => normalizeTr(p.name) === n)
  );
}

export function findDistrictNameInList(
  districts: TurkeyDistrict[],
  district: string,
): string | undefined {
  const d = district.trim();
  if (!d) return undefined;
  const n = normalizeTr(d);
  const exact = districts.find(
    (x) => x.name.localeCompare(d, 'tr', { sensitivity: 'accent' }) === 0,
  );
  if (exact) return exact.name;
  const loose = districts.find((x) => normalizeTr(x.name) === n);
  return loose?.name;
}
