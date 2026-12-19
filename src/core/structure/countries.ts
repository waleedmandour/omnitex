/**
 * Country lookup table (R8.3.5): English, Chinese and Arabic names → ISO 3166-1
 * alpha-2 + alpha-3. The affiliation parser matches suffix patterns; anything
 * unmatched stays literal and unresolved (P4) with a review row.
 */

export interface Country {
  iso2: string;
  iso3: string;
  en: string;
  zh: string;
  ar: string;
  /** common suffix patterns like ", USA." / "，中国。" / "، مصر." */
  suffixes: string[];
}

function c(iso2: string, iso3: string, en: string, zh: string, ar: string, suffixes: string[]): Country {
  return { iso2, iso3, en, zh, ar, suffixes };
}

export const COUNTRIES: Country[] = [
  c("US", "USA", "United States", "美国", "الولايات المتحدة", ["USA", "U.S.A.", "United States of America", "U.S.", "US", "美国", "الولايات المتحدة"]),
  c("GB", "GBR", "United Kingdom", "英国", "المملكة المتحدة", ["UK", "U.K.", "United Kingdom", "Great Britain", "England", "Scotland", "Wales", "英国", "المملكة المتحدة", "إنجلترا"]),
  c("CN", "CHN", "China", "中国", "الصين", ["China", "P. R. China", "PR China", "People's Republic of China", "中国", "中国大陆", "الصين"]),
  c("EG", "EGY", "Egypt", "埃及", "مصر", ["Egypt", "埃及", "مصر"]),
  c("SA", "SAU", "Saudi Arabia", "沙特阿拉伯", "المملكة العربية السعودية", ["Saudi Arabia", "KSA", "沙特阿拉伯", "السعودية", "المملكة العربية السعودية"]),
  c("AE", "ARE", "United Arab Emirates", "阿联酋", "الإمارات العربية المتحدة", ["UAE", "United Arab Emirates", "阿联酋", "الإمارات", "الإمارات العربية المتحدة"]),
  c("QA", "QAT", "Qatar", "卡塔尔", "قطر", ["Qatar", "卡塔尔", "قطر"]),
  c("KW", "KWT", "Kuwait", "科威特", "الكويت", ["Kuwait", "科威特", "الكويت"]),
  c("JO", "JOR", "Jordan", "约旦", "الأردن", ["Jordan", "约旦", "الأردن"]),
  c("MA", "MAR", "Morocco", "摩洛哥", "المغرب", ["Morocco", "摩洛哥", "المغرب"]),
  c("DZ", "DZA", "Algeria", "阿尔及利亚", "الجزائر", ["Algeria", "阿尔及利亚", "الجزائر"]),
  c("TN", "TUN", "Tunisia", "突尼斯", "تونس", ["Tunisia", "突尼斯", "تونس"]),
  c("IQ", "IRQ", "Iraq", "伊拉克", "العراق", ["Iraq", "伊拉克", "العراق"]),
  c("SD", "SDN", "Sudan", "苏丹", "السودان", ["Sudan", "苏丹", "السودان"]),
  c("SY", "SYR", "Syria", "叙利亚", "سوريا", ["Syria", "Syrian Arab Republic", "叙利亚", "سوريا", "سورية"]),
  c("LB", "LBN", "Lebanon", "黎巴嫩", "لبنان", ["Lebanon", "黎巴嫩", "لبنان"]),
  c("LY", "LBY", "Libya", "利比亚", "ليبيا", ["Libya", "利比亚", "ليبيا"]),
  c("YE", "YEM", "Yemen", "也门", "اليمن", ["Yemen", "也门", "اليمن"]),
  c("OM", "OMN", "Oman", "阿曼", "عُمان", ["Oman", "阿曼", "عمان", "سلطنة عمان"]),
  c("PS", "PSE", "Palestine", "巴勒斯坦", "فلسطين", ["Palestine", "巴勒斯坦", "فلسطين"]),
  c("DE", "DEU", "Germany", "德国", "ألمانيا", ["Germany", "德国", "ألمانيا"]),
  c("FR", "FRA", "France", "法国", "فرنسا", ["France", "法国", "فرنسا"]),
  c("IT", "ITA", "Italy", "意大利", "إيطاليا", ["Italy", "意大利", "إيطاليا"]),
  c("ES", "ESP", "Spain", "西班牙", "إسبانيا", ["Spain", "西班牙", "إسبانيا"]),
  c("PT", "PRT", "Portugal", "葡萄牙", "البرتغال", ["Portugal", "葡萄牙", "البرتغال"]),
  c("NL", "NLD", "Netherlands", "荷兰", "هولندا", ["Netherlands", "The Netherlands", "荷兰", "هولندا"]),
  c("BE", "BEL", "Belgium", "比利时", "بلجيكا", ["Belgium", "比利时", "بلجيكا"]),
  c("CH", "CHE", "Switzerland", "瑞士", "سويسرا", ["Switzerland", "瑞士", "سويسرا"]),
  c("AT", "AUT", "Austria", "奥地利", "النمسا", ["Austria", "奥地利", "النمسا"]),
  c("SE", "SWE", "Sweden", "瑞典", "السويد", ["Sweden", "瑞典", "السويد"]),
  c("NO", "NOR", "Norway", "挪威", "النرويج", ["Norway", "挪威", "النرويج"]),
  c("DK", "DNK", "Denmark", "丹麦", "الدنمارك", ["Denmark", "丹麦", "الدنمارك"]),
  c("FI", "FIN", "Finland", "芬兰", "فنلندا", ["Finland", "芬兰", "فنلندا"]),
  c("PL", "POL", "Poland", "波兰", "بولندا", ["Poland", "波兰", "بولندا"]),
  c("RU", "RUS", "Russia", "俄罗斯", "روسيا", ["Russia", "Russian Federation", "俄罗斯", "روسيا"]),
  c("UA", "UKR", "Ukraine", "乌克兰", "أوكرانيا", ["Ukraine", "乌克兰", "أوكرانيا"]),
  c("TR", "TUR", "Turkey", "土耳其", "تركيا", ["Turkey", "Türkiye", "土耳其", "تركيا"]),
  c("IR", "IRN", "Iran", "伊朗", "إيران", ["Iran", "Islamic Republic of Iran", "伊朗", "إيران"]),
  c("IL", "ISR", "Israel", "以色列", "إسرائيل", ["Israel", "以色列", "إسرائيل"]),
  c("CA", "CAN", "Canada", "加拿大", "كندا", ["Canada", "加拿大", "كندا"]),
  c("MX", "MEX", "Mexico", "墨西哥", "المكسيك", ["Mexico", "墨西哥", "المكسيك"]),
  c("BR", "BRA", "Brazil", "巴西", "البرازيل", ["Brazil", "巴西", "البرازيل"]),
  c("AR", "ARG", "Argentina", "阿根廷", "الأرجنتين", ["Argentina", "阿根廷", "الأرجنتين"]),
  c("CL", "CHL", "Chile", "智利", "تشيلي", ["Chile", "智利", "تشيلي"]),
  c("IN", "IND", "India", "印度", "الهند", ["India", "印度", "الهند"]),
  c("PK", "PAK", "Pakistan", "巴基斯坦", "باكستان", ["Pakistan", "巴基斯坦", "باكستان"]),
  c("BD", "BGD", "Bangladesh", "孟加拉国", "بنغلاديش", ["Bangladesh", "孟加拉国", "بنغلاديش"]),
  c("ID", "IDN", "Indonesia", "印度尼西亚", "إندونيسيا", ["Indonesia", "印度尼西亚", "إندونيسيا"]),
  c("MY", "MYS", "Malaysia", "马来西亚", "ماليزيا", ["Malaysia", "马来西亚", "ماليزيا"]),
  c("SG", "SGP", "Singapore", "新加坡", "سنغافورة", ["Singapore", "新加坡", "سنغافورة"]),
  c("TH", "THA", "Thailand", "泰国", "تايلاند", ["Thailand", "泰国", "تايلاند"]),
  c("VN", "VNM", "Vietnam", "越南", "فيتنام", ["Vietnam", "Viet Nam", "越南", "فيتنام"]),
  c("PH", "PHL", "Philippines", "菲律宾", "الفلبين", ["Philippines", "菲律宾", "الفلبين"]),
  c("KR", "KOR", "South Korea", "韩国", "كوريا الجنوبية", ["South Korea", "Korea", "Republic of Korea", "韩国", "한국", "كوريا الجنوبية", "كوريا"]),
  c("JP", "JPN", "Japan", "日本", "اليابان", ["Japan", "日本", "اليابان"]),
  c("AU", "AUS", "Australia", "澳大利亚", "أستراليا", ["Australia", "澳大利亚", "أستراليا"]),
  c("NZ", "NZL", "New Zealand", "新西兰", "نيوزيلندا", ["New Zealand", "新西兰", "نيوزيلندا"]),
  c("ZA", "ZAF", "South Africa", "南非", "جنوب أفريقيا", ["South Africa", "南非", "جنوب أفريقيا"]),
  c("NG", "NGA", "Nigeria", "尼日利亚", "نيجيريا", ["Nigeria", "尼日利亚", "نيجيريا"]),
  c("KE", "KEN", "Kenya", "肯尼亚", "كينيا", ["Kenya", "肯尼亚", "كينيا"]),
  c("ET", "ETH", "Ethiopia", "埃塞俄比亚", "إثيوبيا", ["Ethiopia", "埃塞俄比亚", "إثيوبيا"]),
  c("GH", "GHA", "Ghana", "加纳", "غانا", ["Ghana", "加纳", "غانا"]),
  c("GR", "GRC", "Greece", "希腊", "اليونان", ["Greece", "希腊", "اليونان"]),
  c("IE", "IRL", "Ireland", "爱尔兰", "إيرلندا", ["Ireland", "爱尔兰", "إيرلندا"]),
  c("CZ", "CZE", "Czech Republic", "捷克", "التشيك", ["Czech Republic", "Czechia", "捷克", "التشيك"]),
  c("HU", "HUN", "Hungary", "匈牙利", "المجر", ["Hungary", "匈牙利", "المجر"]),
  c("RO", "ROU", "Romania", "罗马尼亚", "رومانيا", ["Romania", "罗马尼亚", "رومانيا"]),
  c("TW", "TWN", "Taiwan", "台湾", "تايوان", ["Taiwan", "台湾", "تايوان"]),
  c("HK", "HKG", "Hong Kong", "香港", "هونغ كونغ", ["Hong Kong", "香港", "هونغ كونغ"]),
];

const BY_SUFFIX = new Map<string, Country>();
for (const country of COUNTRIES) {
  for (const s of country.suffixes) {
    BY_SUFFIX.set(s.toLowerCase(), country);
  }
}

/** Match a country from the tail of an affiliation line; ISO codes win first. */
export function matchCountry(literal: string): { country: Country; tail: string } | null {
  const t = literal.trim().replace(/[.,;،،]+$/, "");
  // explicit ISO codes: "Greece (GR)" / "US" / "CHN"
  const isoMatch = t.match(/\b(USA?|UK|GBR|KSA|UAE|P\.?\s?R\.?\s?China)\b\.?\s*$/i);
  if (isoMatch) {
    const hit = BY_SUFFIX.get(isoMatch[1]!.toLowerCase());
    if (hit) return { country: hit, tail: t.slice(0, t.length - isoMatch[0].length) };
  }
  // longest suffix match at the end (trailing separators already stripped)
  for (const country of COUNTRIES) {
    for (const s of country.suffixes) {
      const esc = s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const m = t.match(new RegExp(`(?:,|，|،|;|\\s)+\\s*${esc}\\.?\\s*$`, "u"));
      if (m) {
        return { country, tail: t.slice(0, t.length - m[0].length) };
      }
    }
  }
  return null;
}

/** Best-effort parse of one affiliation line into structured fields (R8.3.5). */
export function parseAffiliationLiteral(literalRaw: string, confidence = 0.7) {
  const literal = literalRaw.replace(/\s+/g, " ").trim();
  const cleaned = literal.replace(/\d+\s*$/u, "").replace(/^[*†‡§¶\d]+/u, "").trim();
  const countryHit = matchCountry(cleaned);
  const body = (countryHit ? countryHit.tail : cleaned).replace(/[,，;；]+$/, "").trim();
  const segments = body
    .split(/[,，;；]/)
    .map((s) => s.trim())
    .filter(Boolean);
  const ORG_RE = /(university|institute|department|college|center|centre|laborator|academy|hospital|school|faculty|company|corporation|agency|ministry|council|foundation|society|college)/i;
  let organization: string | null = null;
  let city: string | null = null;
  let addressline: string | null = null;
  let postcode: string | null = null;
  let state: string | null = null;
  // "MA 02139" / "Cambridge, MA 02139" style tail
  const stZip = segments.find((seg) => /\b[A-Z]{2}\s+\d{5}(?:-\d{4})?$/.test(seg));
  if (stZip) {
    const m = stZip.match(/^(.*?\b)?([A-Z]{2})\s+(\d{5}(?:-\d{4})?)$/);
    if (m) {
      state = m[2]!;
      postcode = m[3]!;
    }
  }
  for (const seg of segments) {
    if (stZip === seg && state) continue;
    if (ORG_RE.test(seg)) {
      // prefer the institution-level segment (university/institute/…) when several appear
      if (!organization || /university|institut|academy|college/i.test(seg)) {
        organization = seg;
      }
      continue;
    }
    const pc = seg.match(/^(?:[A-Z]{1,2}-?)?\d{4,6}(?:-[A-Z0-9]{1,4})?$/);
    if (pc && !postcode) {
      postcode = seg;
      continue;
    }
    if (!city && !ORG_RE.test(seg) && seg.split(/\s+/).length <= 4 && !/\b[A-Z]{2}\s+\d{5}/.test(seg)) {
      city = seg;
      continue;
    }
    if (!addressline) addressline = seg;
  }
  // "City, ST 12345, USA" style: pull state from the city segment
  if (city) {
    const m = city.match(/^(.+?)\s+([A-Z]{2})\s+(\d{4,6}(?:-[A-Z0-9]{1,4})?)$/);
    if (m) {
      city = m[1]!;
      state = m[2]!;
      postcode = postcode ?? m[3]!;
    }
  }
  return {
    organization,
    addressline,
    city,
    postcode,
    state,
    country: countryHit?.country.en ?? null,
    countryIso: countryHit?.country.iso2 ?? null,
    literal,
    confidence: countryHit ? Math.max(confidence, 0.75) : confidence * 0.7,
    origin: "rule" as const,
  };
}
