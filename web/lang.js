let lang = new URLSearchParams(globalThis.location?.search).get('lang') === 'en' ? 'en' : 'sk';
const formats = {};
export function t(sk, en) {
  return lang === 'en' ? en : sk;
}
export function num(value, places = 0) {
  const key = lang + places;
  const options = { maximumFractionDigits: places, minimumFractionDigits: places };
  formats[key] ??= new Intl.NumberFormat(t('sk-SK', 'en-GB'), options);
  return formats[key].format(value);
}
export function distance(m) {
  if (m < 1000) return num(m, m < 10 ? 2 : m < 100 ? 1 : 0) + ' m';
  return num(m / 1000, 2) + ' km';
}
export function switchLanguage(next = lang) {
  lang = next;
  document.documentElement.lang = lang;
  document.title = 'Kóta · ' + t('Profily terénu', 'Terrain profiles');
  for (const item of document.querySelectorAll('[data-en]')) {
    item.dataset.sk ??= item.textContent;
    item.textContent = item.dataset[lang];
  }
  for (const item of document.querySelectorAll('[data-label]')) {
    const label = t(...item.dataset.label.split('|'));
    item.setAttribute('aria-label', label);
    if (item.tagName === 'BUTTON') item.title = label;
  }
  for (const key of ['sk', 'en'])
    document.getElementById(key).setAttribute('aria-pressed', String(key === lang));
}
