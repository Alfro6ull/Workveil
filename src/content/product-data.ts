import { isDisplayedPrice, isSteamProduct } from '../model/site-adapters';

export const productFields = '.game_info_panel_widget, .header_buy_row, .buy_message, #developers_list, #game_area_purchase, .sysreq_tabs, [itemprop], meta[name="author"], meta[name="twitter:creator"], meta[property="twitter:creator"]';
const product = '[itemtype$="/Product" i], [data-product-page], .product-page, .product_page, .view_game_page';
const hidden = '[data-workveil-rule="hide"]';
const normalize = (text?: string | null) => text?.replace(/\s+/g, ' ').trim() || '';

function value(node: Element | null | undefined) {
  if (!node || node.closest(hidden)) return '';
  if (node instanceof HTMLMetaElement) return normalize(node.content);
  if (node.querySelector(hidden)) {
    const copy = node.cloneNode(true) as Element;
    copy.querySelectorAll(hidden).forEach(el => el.remove());
    return normalize(copy.textContent);
  }
  return normalize(node.textContent);
}

function itchFacts(scope: HTMLElement) {
  let author = '', platforms = '';
  for (const row of scope.querySelectorAll<HTMLTableRowElement>('.game_info_panel_widget tr')) {
    const [label, field] = row.cells;
    const key = value(label);
    if (/^(?:authors?|作者|开发者|開發者)$/i.test(key)) author = value(field);
    if (/^(?:platforms?|平台|平臺)$/i.test(key) || field?.querySelector('a[href*="/games/platform-"]')) platforms = value(field);
  }
  const price = value(scope.querySelector(':scope > .header_buy_row .buy_message') ??
    scope.querySelector('.left_col > .buy_row .buy_message'));
  return { author, platforms, price };
}

function steamFacts(scope: HTMLElement, title: string) {
  const offers = Array.from(scope.querySelectorAll('#game_area_purchase .game_area_purchase_game')).flatMap(offer => {
    if (offer.closest('.game_area_dlc_section, .game_area_dlc_row, .demo_above_purchase, ' + hidden) ||
      offer.querySelector('input[name="bundleid"]')) return [];
    const price = value(offer.querySelector('.discount_final_price') ?? offer.querySelector('.game_purchase_price'));
    if (!isDisplayedPrice(price)) return [];
    const name = value(offer.querySelector('h1,h2')).replace(/^(?:buy\s+|purchase\s+|购买\s*|購買\s*)/i, '');
    return [{ name, price }];
  });
  const base = offers.find(offer => offer.name.toLocaleLowerCase() === title.toLocaleLowerCase());
  const platforms = [...new Set(Array.from(scope.querySelectorAll('.sysreq_tab[data-os]'), value).filter(Boolean))].join(', ');
  return { author:value(scope.querySelector('#developers_list')), platforms, price:base?.price || '' };
}

function schemaFacts(scope: HTMLElement) {
  const properties = (name: string) => Array.from(scope.querySelectorAll(`[itemprop~="${name}"]`)).filter(el =>
    el.closest(product) === scope && !el.closest(hidden));
  const joined = (name: string) => [...new Set(properties(name).map(n => value(n.querySelector('[itemprop~="name"]') ?? n)).filter(Boolean))].join(', ');
  const prices = properties('price');
  let price = '';
  if (prices.length === 1) {
    const el = prices[0];
    const offer = el.closest('[itemprop~="offers"]') ?? scope;
    const amount = value(el);
    const currency = value(offer.querySelector('[itemprop~="priceCurrency"]'));
    if (amount) price = currency && !amount.toUpperCase().includes(currency.toUpperCase()) ? amount + ' ' + currency : amount;
  }
  return { author:joined('author') || joined('creator'), platforms:joined('operatingSystem') || joined('gamePlatform'), price };
}

export function productFacts(scope: HTMLElement, title: string) {
  const steam = isSteamProduct(new URL(location.href)) && !!scope.querySelector('#appHubAppName');
  const itch = scope.matches('.view_game_page');
  const facts = steam ? steamFacts(scope, title) : itch ? itchFacts(scope) : schemaFacts(scope);
  const author = facts.author || (itch ? value(document.querySelector('meta[name="author"], meta[name="twitter:creator"], meta[property="twitter:creator"]')) : '');
  return [[steam ? '开发商' : '作者', author], ['平台', facts.platforms], [steam ? '本体价格' : '价格', facts.price]].filter(([, text]) => text);
}
