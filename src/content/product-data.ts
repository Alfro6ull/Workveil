import { isDisplayedPrice, isSteamProduct } from '../model/site-adapters';

export const productFields = '.game_info_panel_widget, .header_buy_row, .buy_message, #developers_list, #game_area_purchase, .sysreq_tabs, [itemprop], meta[name="author"], meta[name="twitter:creator"], meta[property="twitter:creator"]';
const product = '[itemtype$="/Product" i], [data-product-page], .product-page, .product_page, .view_game_page';
const hidden = '[data-workveil-rule="hide"]';
const normalize = (text?: string | null) => text?.replace(/\s+/g, ' ').trim() || '';

function value(node: Element | null | undefined, omit = hidden) {
  if (!node || node.closest(omit)) return '';
  if (node instanceof HTMLMetaElement) return normalize(node.content);
  if (node.querySelector(omit)) {
    const copy = node.cloneNode(true) as Element;
    copy.querySelectorAll(omit).forEach(el => el.remove());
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

export interface ProductOffer {
  source: HTMLElement;
  name: string;
  kind: '本体' | '版本' | 'DLC' | '捆绑包';
  price: string;
  original: string;
  discount: string;
  href: string;
  hasControl: boolean;
}

const offerRow = '.game_area_purchase_game, .game_area_dlc_row';
const offerPrice = '.discount_final_price, .game_purchase_price, .game_area_dlc_price';
const unavailable = hidden + ', [hidden], [inert]';
const inactive = unavailable + ', [aria-hidden="true"]';
const omitLabel = inactive + ', .bundle_label, .dlc_highlight_reason_container, .ds_flag';

export function purchaseControl(source: HTMLElement) {
  const controls = Array.from(source.querySelectorAll<HTMLElement>(
    '.btn_addtocart a[href], .btn_addtocart button, a.btn_addtocart[href], button.btn_addtocart'
  )).filter(n => n.closest(offerRow) === source && !n.closest(inactive + ', .btn_packageinfo, :disabled, [aria-disabled="true"], .btn_disabled') &&
    n.getClientRects().length && getComputedStyle(n).visibility === 'visible');
  return controls.length === 1 ? controls[0] : undefined;
}

export function dlcHref(source: HTMLElement) {
  return source instanceof HTMLAnchorElement && source.matches('.game_area_dlc_row[href]') && !source.closest(inactive) &&
    source.origin === location.origin && isSteamProduct(new URL(source.href)) ? source.href : '';
}

function steamOffers(scope: HTMLElement, title: string, dlcPage: boolean) {
  const offers: ProductOffer[] = [];
  const purchase = scope.querySelector('#game_area_purchase');
  if (!purchase) return offers;
  for (const source of purchase.querySelectorAll<HTMLElement>(offerRow)) {
    const dlc = source.matches('.game_area_dlc_row');
    if (source.closest(inactive + ', .demo_above_purchase') || (!dlc && source.closest('.game_area_dlc_section'))) continue;
    const heading = source.querySelector(dlc ? '.game_area_dlc_name' : ':scope > h1, :scope > h2');
    const label = value(heading, omitLabel);
    const name = dlc ? label : label.replace(/^(?:buy\s+|purchase\s+|购买\s*|購買\s*)/i, '');
    // A DLC price can wrap the strike-through, the final price and an accessibility summary.
    // Steam marks the visible sale figures aria-hidden beside that spoken summary.
    const amounts = Array.from(source.querySelectorAll(offerPrice)).filter(n =>
      n.closest(offerRow) === source && !n.closest(unavailable) && !n.querySelector(offerPrice));
    if (!name || amounts.length !== 1) continue;
    const amount = amounts[0];
    const price = value(amount, unavailable);
    if (!isDisplayedPrice(price)) continue;
    const sale = amount.matches('.discount_final_price') ? amount.closest('.discount_block, .game_area_dlc_price, .game_purchase_action_bg') : null;
    const bundle = !!source.querySelector('input[name="bundleid"], .bundle_label, a[href*="/bundle/"].btn_blue_steamui');
    const current = name.toLocaleLowerCase() === title.toLocaleLowerCase();
    offers.push({
      source, name, kind:dlc ? 'DLC' : bundle ? '捆绑包' : current ? (dlcPage ? 'DLC' : '本体') : '版本', price,
      original:value(sale?.querySelector('.discount_original_price'), unavailable),
      discount:value(sale?.querySelector('.discount_pct'), unavailable),
      href:dlcHref(source), hasControl:!dlc && !!purchaseControl(source),
    });
  }
  return offers;
}

function steamFacts(scope: HTMLElement, offers: ProductOffer[], title: string) {
  const base = offers.find(o => o.kind !== '捆绑包' && o.source.matches('.game_area_purchase_game') &&
    o.name.toLocaleLowerCase() === title.toLocaleLowerCase());
  const platforms = [...new Set(Array.from(scope.querySelectorAll('.sysreq_tab[data-os]'), n => value(n)).filter(Boolean))].join(', ');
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

export function productDetails(scope: HTMLElement, title: string) {
  const steam = isSteamProduct(new URL(location.href)) && !!scope.querySelector('#appHubAppName');
  const dlcPage = steam && !!scope.querySelector('.game_area_dlc_bubble');
  const offers = steam ? steamOffers(scope, title, dlcPage) : [];
  const itch = scope.matches('.view_game_page');
  const facts = steam ? steamFacts(scope, offers, title) : itch ? itchFacts(scope) : schemaFacts(scope);
  const author = facts.author || (itch ? value(document.querySelector('meta[name="author"], meta[name="twitter:creator"], meta[property="twitter:creator"]')) : '');
  const fields = [[steam ? '开发商' : '作者', author], ['平台', facts.platforms], [steam && !dlcPage ? '本体价格' : '价格', facts.price]].filter(([, text]) => text);
  return { fields, offers };
}
