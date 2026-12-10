import { dlcHref, purchaseControl, type ProductOffer } from './product-data';

const previewRows = 3;

export function createOfferTable(section: HTMLElement) {
  const body = section.querySelector('tbody')!;
  const more = section.querySelector<HTMLButtonElement>('.more-offers')!;
  let offers: ProductOffer[] = [];
  let expanded = false;

  function showRows() {
    const remaining = offers.length - previewRows;
    for (const row of body.rows) row.hidden = !expanded && row.sectionRowIndex >= previewRows;
    more.hidden = remaining <= 0;
    more.setAttribute('aria-expanded', String(expanded));
    more.textContent = expanded ? '收起其余报价' : remaining > 0 ? '查看其余 ' + remaining + ' 项' : '';
  }
  more.addEventListener('click', () => { expanded = !expanded; showRows(); });

  function makeRow(offer: ProductOffer) {
    const row = document.createElement('tr');
    const item = document.createElement('th');
    item.scope = 'row';
    const kind = document.createElement('small');
    kind.textContent = offer.kind;
    item.append(offer.name, kind);
    row.append(item);
    const price = row.insertCell();
    const current = document.createElement('strong');
    current.textContent = offer.price;
    price.append(current);
    if (offer.original || offer.discount) {
      const sale = document.createElement('div');
      sale.className = 'offer-sale';
      if (offer.discount) {
        const discount = document.createElement('span');
        discount.textContent = offer.discount;
        sale.append(discount);
      }
      if (offer.original && offer.original !== offer.price) {
        const original = document.createElement('s');
        original.setAttribute('aria-label', '原价 ' + offer.original);
        original.textContent = offer.original;
        sale.append(original);
      }
      price.append(sale);
    }
    const entrance = row.insertCell();
    if (offer.href) {
      const link = document.createElement('a');
      link.href = offer.href;
      link.textContent = '查看商品';
      link.setAttribute('aria-label', '查看商品，' + offer.name);
      entrance.append(link);
    } else if (offer.hasControl) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = '定位购买项';
      button.setAttribute('aria-label', '定位购买项，' + offer.name);
      entrance.append(button);
    } else {
      entrance.textContent = '—';
    }
    return row;
  }

  function followEntrance(event: MouseEvent) {
    const entrance = event.target;
    if (!(entrance instanceof HTMLButtonElement || entrance instanceof HTMLAnchorElement)) return;
    const row = entrance.closest('tr');
    const source = row && offers[row.sectionRowIndex]?.source;
    if (!source?.isConnected) { event.preventDefault(); return; }
    if (entrance instanceof HTMLAnchorElement) {
      const href = dlcHref(source);
      if (href) entrance.href = href;
      else event.preventDefault();
    } else if (event.type === 'click') {
      const target = purchaseControl(source);
      target?.focus({ preventScroll:true });
      target?.scrollIntoView({ block:'center', behavior:'instant' });
    }
  }
  body.addEventListener('click', followEntrance);
  body.addEventListener('auxclick', followEntrance);

  function update(next: ProductOffer[]) {
    section.hidden = next.length < 2;
    if (section.hidden) next = [];
    if (!next.length && !offers.length) return;
    const previous = offers;
    offers = next;
    const active = (section.getRootNode() as ShadowRoot).activeElement?.closest('tr');
    const focused = active && previous[active.sectionRowIndex];
    const rows = new Map(previous.map((o, i) => [o.source, body.rows[i]]));
    for (const [index, offer] of next.entries()) {
      let row = rows.get(offer.source);
      const key = JSON.stringify([offer.name, offer.kind, offer.price, offer.original, offer.discount, offer.href, offer.hasControl]);
      if (!row || row.dataset.quote !== key) {
        const replacement = makeRow(offer);
        replacement.dataset.quote = key;
        row?.replaceWith(replacement);
        row = replacement;
      }
      if (body.rows[index] !== row) body.insertBefore(row, body.rows[index] ?? null);
      rows.delete(offer.source);
    }
    for (const row of rows.values()) row.remove();
    if (next.length <= previewRows) expanded = false;
    showRows();
    if (focused && !active.isConnected) {
      const index = next.findIndex(o => o.source === focused.source || (o.name === focused.name && o.kind === focused.kind));
      body.rows[index]?.querySelector<HTMLElement>('button, a')?.focus({ preventScroll:true });
    }
  }

  function collapse(event?: KeyboardEvent) {
    if (!expanded || (event && !event.composedPath().includes(section))) return;
    expanded = false;
    showRows();
    if (event) { event.preventDefault(); more.focus({ preventScroll:true }); }
  }

  return { update, collapse };
}
