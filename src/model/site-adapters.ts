export const phpbbPost = '.post[id^="p"]:has(.postbody .content)';
export const ngaPost = 'table.postbox:has(> tbody > tr.postrow > td .postcontent.ubbcode[id^="postcontent"])';

export const postSelector = [
  '[data-post]', '[data-forum-post]', '[data-reply]', '.forum-post', '.discussion-reply', 'article.reply',
  'article[itemtype*="DiscussionForumPosting"]', '.post[data-post-id]', phpbbPost, ngaPost,
].join(',');

export function replyParts(post: Element) {
  const nga = post.matches(ngaPost);
  const phpbb = post.matches(phpbbPost);
  const body = post.querySelector(nga ? 'tr.postrow > td .postcontent.ubbcode' : phpbb ? '.postbody .content' :
    ':scope > [data-post-body], :scope > .post-body, :scope > .reply-body') ?? post;
  // NGA's narrow layout leaves an empty desktop profile with the same author ID.
  const mobileHeader = nga ? post.querySelector('.posterInfoLine:has([id^="postauthor"])') : null;
  const header = mobileHeader ?? post.querySelector(nga ? '.posterinfo' : phpbb ? '.postbody .author' : ':scope > header') ?? post;
  function metadata(scope: Element, selector: string) {
    return Array.from(scope.querySelectorAll(selector)).find(node =>
      !(body !== post && body.contains(node)) && !node.closest('blockquote,.quote') && node.closest(postSelector) === post) ?? null;
  }
  const author = metadata(header, nga ? '[id^="postauthor"]' : phpbb ? '.username,.username-coloured' :
    '[data-author],[rel="author"],.author,.username') ?? (phpbb ? metadata(header, 'strong') : null);
  const time = nga ? metadata(post, '.postInfo [id^="postdate"]') : metadata(header, 'time,[data-time]');
  const floor = metadata(post, mobileHeader ? '.postInfo [id^="postoptswb"]' : nga ? '.posterinfo a[name^="l"]' : '[data-floor],.floor,.post-number');
  return { nga, phpbb, body, header, author, time, floor, quotes:nga ? '.quote, blockquote' : 'blockquote' };
}

export function isSteamProduct(page: URL) {
  return page.hostname === 'store.steampowered.com' && /^\/app\/\d+(?:\/|$)/.test(page.pathname);
}

export function isDisplayedPrice(value: string) {
  return /\p{N}/u.test(value) || /free|免费|免費|gratis|gratuit|kostenlos/i.test(value);
}

export function steamRoot(clone: Document, capturedAt: string): Element | undefined {
  const title = clone.querySelector('#appHubAppName')?.textContent?.trim();
  if (!title) return;

  const root = clone.createElement('section');
  const heading = clone.createElement('h1');
  heading.textContent = title;
  root.append(heading);

  function table(caption: string, anchor?: string) {
    const grid = clone.createElement('table');
    if (anchor) grid.id = anchor;
    grid.createCaption().textContent = caption;
    root.append(grid);
    return (label: string, value: string | Node) => {
      const row = grid.insertRow();
      const header = clone.createElement('th');
      header.scope = 'row';
      header.textContent = label;
      row.append(header);
      row.insertCell().append(value);
    };
  }

  const metadata = table('商品信息', 'appHubAppName');
  metadata('名称', title);
  for (const [selector, label] of [
    ['#developers_list', '开发商'], ['.dev_row + .dev_row .summary', '发行商'],
    ['.release_date .date', '发行日期'],
  ]) {
    const field = clone.querySelector(selector);
    if (field?.textContent?.trim()) metadata(label, field.cloneNode(true));
  }

  const purchase = clone.querySelector('#game_area_purchase');
  if (purchase) {
    const amountSelector = '.discount_final_price, .game_purchase_price, .game_area_dlc_price';
    const amounts = Array.from(purchase.querySelectorAll(amountSelector));
    const prices = amounts.flatMap(price => {
      if (price.querySelector(amountSelector)) return [];
      const value = price.textContent?.replace(/\s+/g, ' ').trim();
      if (!value || !isDisplayedPrice(value)) return [];
      const offer = price.closest('.game_area_dlc_row, .game_area_purchase_game, .game_area_dlc_section') ?? price.parentElement!;
      const sectionOffer = offer.matches('.game_area_dlc_section');
      const currency = price.getAttribute('data-currency')?.trim()
        || (!sectionOffer && offer.querySelector('[itemprop="priceCurrency"]')?.getAttribute('content')?.trim());
      // A DLC section can display its own checkout amount outside every base-game
      // offer. Keep that amount paired with its section, not the nearest game.
      const label = sectionOffer ? offer.querySelector(':scope > h2')?.textContent?.trim() || '附加内容报价'
        : offer.querySelector('.game_area_dlc_name, h1, h2')?.textContent?.trim();
      return [{ label: label || '当前报价', value, currency }];
    });
    if (prices.length) {
      const purchaseRows = table('页面报价', 'game_area_purchase');
      for (const { label, value, currency } of prices) {
        purchaseRows(label, value);
        if (currency) purchaseRows('币种', currency);
      }
      purchaseRows('采集时间', capturedAt);
    }
  }

  const requirements = clone.querySelector('.sysreq_contents');
  if (requirements) {
    const panels = Array.from(requirements.querySelectorAll('.game_area_sys_req'));
    for (const panel of panels) {
      const platform = panel.getAttribute('data-os');
      const tab = Array.from(clone.querySelectorAll('.sysreq_tab')).find(item => item.getAttribute('data-os') === platform);
      const caption = tab?.textContent?.trim() || platform || '系统需求';
      const groups = Array.from(panel.querySelectorAll('ul.bb_ul'));
      if (!groups.length) continue;
      const rows = table(caption, requirements.parentElement?.id || undefined);
      for (const group of groups) {
        const level = group.parentElement?.querySelector(':scope > strong')?.textContent?.trim();
        for (const item of group.querySelectorAll(':scope > li')) {
          const label = item.querySelector(':scope > strong')?.textContent?.trim() ?? '';
          const value = item.cloneNode(true) as HTMLElement;
          value.querySelector(':scope > strong')?.remove();
          const content = clone.createDocumentFragment();
          content.append(...value.childNodes);
          if (!content.textContent?.trim()) continue;
          rows([level, label].filter(Boolean).join(' ') || '要求', content);
        }
      }
    }
  }

  const description = clone.querySelector('#game_area_description');
  if (description) root.append(description.cloneNode(true));
  const languages = clone.querySelector('#languageTable, .game_language_options');
  if (languages) root.append(languages.cloneNode(true));
  const quote = clone.querySelector('.game_description_snippet');
  if (!description && quote) root.append(quote.cloneNode(true));
  return root;
}
