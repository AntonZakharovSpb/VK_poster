(() => {
  if (globalThis.TriSloga) return;
  let settings = {...AZVK.defaults};
  let OWNER = null, PATH = null, NAME = '';
  function configure(nextSettings,community) {
    settings = AZVK.normalizeSettings(nextSettings);
    if (!community || !/^-[1-9]\d*$/u.test(community.owner) || !community.path || !community.name)
      throw new Error('Не удалось определить выбранное сообщество.');
    ({owner:OWNER,path:PATH,name:NAME} = community);
  }
  const isCommunityName = text => normalize(text).toLocaleLowerCase('ru') === NAME.toLocaleLowerCase('ru');
  const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
  const normalize = text => (text || '').replace(/\s+/g, ' ').trim();
  const visible = el => !!el && !el.closest('[hidden],[aria-hidden="true"]') &&
    getComputedStyle(el).display !== 'none' && getComputedStyle(el).visibility !== 'hidden' &&
    el.getBoundingClientRect().width > 0 && el.getBoundingClientRect().height > 0;
  const all = (scope, selector) => [...scope.querySelectorAll(selector)];
  const label = el => normalize(el.getAttribute('aria-label') || el.getAttribute('title') || el.textContent);
  const state = {running: false, stopped: false, stage: '', logs: [], composer: null, photo: null, audio: null, panel: null,
    photoAttached: false, audioSelectionVerified: null, communityContext: false};
  function captchaVisible() {
    return all(document,'iframe[src*="captcha"],iframe[src*="challenge"],input[name*="captcha"],[data-testid*="captcha" i],[id*="captcha" i],.captcha').some(visible);
  }
  function pauseForCaptcha() {
    if(!state.batch || state.captchaPaused || !captchaVisible()) return;
    state.captchaPaused=true;
    log('CAPTCHA: действия приостановлены. Решите её и нажмите «ОК — продолжить» в расширении.');
    message({type:'batchCaptcha',batchId:state.batch.id,paused:true}).catch(()=>{});
  }
  async function captchaGate() {
    if(state.stopped || state.batchStopped) throw new Error('Остановлено пользователем.');
    const started=Date.now();pauseForCaptcha();
    while(state.captchaPaused) {
      if(state.stopped || state.batchStopped) throw new Error('Остановлено пользователем.');
      await delay(200);
    }
    return Date.now()-started;
  }
  new MutationObserver(pauseForCaptcha).observe(document.documentElement,{subtree:true,childList:true,attributes:true});

  function one(items, description) {
    const matches = [...new Set(items)].filter(visible);
    if (matches.length !== 1) throw new Error(`${description}: найдено элементов — ${matches.length}.`);
    return matches[0];
  }
  function control(scope, regex) {
    return all(scope, 'button,[role="button"],[role="menuitem"],a,[tabindex="0"]').filter(el => regex.test(label(el)));
  }
  function log(text) {
    state.logs.push(`${new Date().toLocaleTimeString('ru-RU')} · ${text}`);
    if (state.panel) state.panel.querySelector('pre').textContent = state.logs.join('\n');
  }
  async function until(fn, description, timeout = 15000) {
    let end = Date.now() + timeout;
    while (Date.now() < end) {
      end += await captchaGate();
      if (state.stopped) throw new Error('Остановлено пользователем.');
      const result = fn();
      if (result) return result;
      await delay(200);
    }
    throw new Error(`Не найдено: ${description}.`);
  }
  async function click(el) {
    await captchaGate();
    if (state.stopped) throw new Error('Остановлено пользователем.');
    if (!visible(el)) throw new Error('Нужная кнопка сейчас скрыта.');
    el.scrollIntoView({block: 'center'});
    // Let sticky headers/React settle after scrolling before sending the press.
    await delay(120);
    await captchaGate();
    if (!el.isConnected && el.dataset.testid) {
      el = one(all(document, `[data-testid="${CSS.escape(el.dataset.testid)}"]`), 'обновлённая кнопка');
    }
    if (state.stopped) throw new Error('Остановлено пользователем.');
    if (!visible(el) || el.disabled || el.getAttribute('aria-disabled') === 'true') throw new Error('Кнопка недоступна.');
    const rect = el.getBoundingClientRect();
    const options = {bubbles: true, cancelable: true, composed: true, view: window,
      clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2, button: 0, detail: 1};
    // Some VK controls open on a pointer/mouse press rather than a lone click.
    for (const type of ['pointerover', 'mouseover', 'pointerenter', 'mouseenter', 'pointermove', 'mousemove',
                        'pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) {
      await captchaGate();
      if(state.stopped || state.batchStopped) throw new Error('Остановлено пользователем.');
      if (type === 'pointerup') el.focus?.({preventScroll: true});
      const down = type.endsWith('down');
      const EventClass = type.startsWith('pointer') ? PointerEvent : MouseEvent;
      el.dispatchEvent(new EventClass(type, {...options, bubbles: !type.endsWith('enter'), buttons: down ? 1 : 0,
        pointerId: 1, pointerType: 'mouse', isPrimary: true}));
    }
  }
  async function message(data) {
    const reply = await chrome.runtime.sendMessage(data);
    if (!reply?.ok) throw new Error(reply?.error || 'Нет ответа от расширения.');
    return reply;
  }
  function panel() {
    let host = document.getElementById('tri-sloga-extension-panel');
    if (!host) {
      host = document.createElement('div'); host.id = 'tri-sloga-extension-panel';
      host.style.cssText = 'position:fixed;right:18px;bottom:18px;z-index:2147483647';
      document.documentElement.append(host);
      const root = host.attachShadow({mode: 'open'});
      root.innerHTML = `<style>:host{font:13px "Segoe UI",sans-serif;color:#17212d}section{width:330px;background:white;border:1px solid #d4dfec;box-shadow:0 8px 32px #17212d25;border-radius:16px;padding:16px}header{display:flex;justify-content:space-between;align-items:center;font-size:16px;font-weight:600}pre{white-space:pre-wrap;overflow:auto;max-height:220px;font:12px/1.6 "Segoe UI",sans-serif;color:#4c5e73}button{border:0;border-radius:8px;padding:8px 10px;background:#e9f1fc;color:#006edd;cursor:pointer;font:12px "Segoe UI"}.actions{display:flex;gap:8px;flex-wrap:wrap}.reset{margin-top:8px}small{color:#657688;font-size:11px}</style><section><header>AZ_vk_poster <button id="hide">Скрыть</button></header><pre></pre><div class="actions"><button id="stop">Остановить</button><button id="copy">Копировать журнал</button></div><button class="reset" id="fixed">Исправлено — повторить</button><button class="reset" id="reset">Я проверил стену: разрешить новую попытку</button><p><small>Устраните причину ошибки и нажмите «Исправлено — повторить».</small></p></section>`;
      root.getElementById('fixed').onclick = async () => {
        if (state.running) return;
        const {publicationAttempt} = await chrome.storage.local.get('publicationAttempt');
        const uncertain = publicationAttempt?.status === 'pending';
        if (uncertain && !confirm('Проверьте стену: предыдущий пост мог появиться. Подтвердите, что его нет, прежде чем создавать новый.')) return;
        try { await message({type:'batchResume', confirmNoPost:uncertain}); }
        catch (error) { panel(); log(error.message); }
      };
      root.getElementById('hide').onclick = () => { host.style.display = 'none'; };
      root.getElementById('stop').onclick = () => {
        state.stopped = true; log('Останавливаю действия и расписание…');
        state.batchStopped=true; message({type: 'batchStop'}).catch(() => {});
      };
      root.getElementById('copy').onclick = async () => {
        try { await navigator.clipboard.writeText(state.logs.join('\n')); log('Журнал скопирован.'); }
        catch { log('Не удалось скопировать. Журнал можно выделить вручную.'); }
      };
      root.getElementById('reset').onclick = async () => {
        if (state.running) { log('Сначала дождитесь завершения текущей попытки.'); return; }
        if (confirm('Проверьте стену сообщества. Предыдущий пост мог быть опубликован. Разрешить НОВУЮ попытку?')) {
          await chrome.storage.local.remove('publicationAttempt'); log('Разрешена новая попытка.');
        }
      };
      state.panel = root;
    } else { host.style.display = 'block'; }
    state.panel.querySelector('pre').textContent = state.logs.join('\n');
  }

  function photoCandidates(scope = document) {
    const result = new Map();
    for (const anchor of all(scope, 'a[href]')) {
      if (anchor.closest('[data-testid="post"],.wall_item')) continue;
      const id = anchor.getAttribute('href')?.match(new RegExp(`(?:/|^)photo(${OWNER}_\\d+)`))?.[1];
      const img = anchor.querySelector('img');
      if (id && img && visible(anchor) && (img.currentSrc || img.src)) {
        result.set(id, {id, url: anchor.href, image: img.currentSrc || img.src});
      }
    }
    for (const item of all(scope, '[data-photo-id]')) {
      const id = item.dataset.photoId;
      const img = item.querySelector('img');
      if (id?.startsWith(OWNER + '_') && visible(item) && img?.src && !item.closest('[data-testid="post"]')) {
        result.set(id, {id, url: `${location.origin}/photo${id}`, image: img.currentSrc || img.src});
      }
    }
    return [...result.values()];
  }
  function audioCandidates(scope = document) {
    const result = new Map();
    for (const row of all(scope, '[data-audio-id],.audio_row[data-full-id]')) {
      const id = row.dataset.audioId || row.dataset.fullId;
      if (!id?.startsWith(OWNER + '_') || !visible(row) || row.closest('[data-testid="post"],.wall_item')) continue;
      const {title,artist,duration}=audioMetadata(row);
      if (title) result.set(id, {id, title, artist, duration});
    }
    return [...result.values()];
  }
  function communitySection(name) {
    const old=all(document,`[data-testid="group_tab_${name}"]`).find(visible);
    if(old)return old;
    const pattern=name==='audios'?/^Музыка$/iu:/^(Посты|Записи|Стена)$/iu;
    const tabs=control(document,pattern).filter(el=>visible(el) && (el.tagName==='BUTTON' || el.getAttribute('role')==='tab' ||
      (el.tagName==='A' && new URL(el.href,location.href).pathname.replace(/\/$/u,'')===PATH)));
    return tabs.length===1?tabs[0]:null;
  }
  async function section(name) {
    const tab = await until(() => communitySection(name), `вкладка ${name}`);
    await click(tab);
    await delay(1000);
    if (location.pathname.replace(/\/$/u,'') !== PATH) throw new Error('VK открыл другую страницу. Откройте сообщество и запустите снова.');
  }
  async function collectMedia() {
    state.stage = 'community music';
    state.audio = {id:null,title:state.songTitle || '',artist:settings.artist};
    if (!communitySection('audios')) {
      log('В сообществе нет вкладки музыки. Использую поиск выбранного исполнителя.');
      return;
    }
    await section('audios');
    try {
      const audios = await until(() => { const items = audioCandidates(); return items.length ? items : null; }, 'песни сообщества', 5000);
      state.audio = audios[Math.floor(Math.random() * audios.length)];
      log(`Резервная песня на случай пустого поиска: ${state.audio.artist} — ${state.audio.title}.`);
    } catch (error) {
      if (state.stopped) throw error;
      log('В сообществе нет доступных песен. Использую поиск выбранного исполнителя.');
    }
    await section('wall');
  }

  function composerCandidates() {
    const modern = all(document, '[data-testid="posting_modal_box"],[role="dialog"],.box_layout').filter(visible).map(root => {
      const editor = all(root, '[contenteditable="true"],textarea').find(visible);
      if(!root.matches('[data-testid="posting_modal_box"]') && (!control(root,/^(Далее|Опубликовать|Добавить в очередь|Запланировать)$/u).some(visible) ||
          /коммент|ответ/iu.test(editor?.getAttribute('aria-label')||editor?.getAttribute('placeholder')||'')))return null;
      return editor ? {root, editor, publish: control(root, /^Опубликовать$/u).find(visible), modern: true} : null;
    }).filter(Boolean);
    if (modern.length) return modern.filter(item=>!modern.some(other=>other!==item && item.root.contains(other.root)));
    const publishButtons = control(document, /^Опубликовать$/u).filter(visible);
    const result = [];
    for (const button of publishButtons) {
      let parent = button.parentElement;
      for (let i = 0; parent && parent !== document.body && i < 14; i++, parent = parent.parentElement) {
        const editors = all(parent, '[contenteditable="true"],textarea').filter(el => visible(el) &&
          !/коммент|ответ/iu.test(el.getAttribute('aria-label') || el.getAttribute('placeholder') || '') &&
          !el.closest('[data-testid="wall_comments_comment_root"],[data-testid="wall_comments_layout_root"]'));
        if (editors.length === 1 && !parent.querySelector('[data-testid="feed-items"]')) {
          result.push({root: parent, editor: editors[0], publish: button}); break;
        }
      }
    }
    return result;
  }
  async function openComposer({unattended = false} = {}) {
    if (composerCandidates().length) throw new Error('Уже открыт редактор с черновиком. Завершите или закройте его перед запуском.');
    const create = await until(() => {
      const old=all(document,'[data-testid="group_publish_create_button"]').filter(visible);
      const buttons=old.length?old:control(document,/^(Создать|Создать пост|Создать запись)$/u).filter(visible);
      return buttons.length?one(buttons,'кнопка «Создать» сообщества'):null;
    }, 'кнопка «Создать»');
    state.communityContext = !!create.closest('[data-testid="group_publish_block"]') &&
      location.pathname.replace(/\/$/u,'') === PATH && all(document,'[data-testid="group-name"],.group_name,#group_name,.page_name').some(el=>isCommunityName(el.textContent)) &&
      all(document,'[data-testid="group_manage_menu_manage"]').some(visible);
    if(!state.communityContext && !create.dataset.testid) {
      const resolved=AZVK.resolveCommunity(settings.communityUrl);
      state.communityContext=resolved.owner===OWNER && resolved.path===PATH && isCommunityName(resolved.name);
    }
    await click(create);
    const detect = () => {
      if (composerCandidates().length) return {editor: true};
      const menu = creationMenuItems();
      return menu.length ? {menu} : null;
    };
    let opened;
    try { opened = await until(detect, 'меню создания поста или редактор', 5000); }
    catch (error) {
      if (state.stopped) throw error;
      if (unattended) throw new Error('VK не открыл меню создания поста автоматически. Скачайте диагностику: требуется настройка интерфейса.');
      log('VK не открыл меню автоматически. Нажмите «Создать» на странице VK; я продолжу после открытия меню.');
      opened = await until(detect, 'меню после нажатия «Создать»', 120000);
    }
    if (opened.menu) await click(one(opened.menu, 'пункт «Пост»'));
    const items = await until(() => { const list = composerCandidates(); return list.length ? list : null; }, 'редактор новой публикации');
    if (items.length !== 1) throw new Error('Открыто несколько редакторов публикации.');
    state.composer = items[0];
    if (normalize(state.composer.editor.textContent || state.composer.editor.value)) throw new Error('В редакторе уже есть текст. Черновик сохранён; очистите его вручную перед новым запуском.');
    return items[0];
  }
  function creationMenuItems() {
    const regex = /^(Запись|Пост|Создать запись|Написать запись)$/u;
    const items = [];
    for (const root of all(document, '[data-testid="dropdownactionsheet"],[role="menu"],[role="dialog"]')) {
      if (!visible(root) || root.matches('[data-testid="posting_modal_box"]')) continue;
      const controls = control(root, regex).filter(visible);
      if (controls.length) { items.push(...controls); continue; }
      // VK also renders plain spans inside clickable cells without menuitem roles.
      const leaves = all(root, 'span,div').filter(el => visible(el) && regex.test(normalize(el.textContent)) &&
        !all(el,'span,div').some(child=>regex.test(normalize(child.textContent))));
      items.push(...leaves);
    }
    return [...new Set(items)];
  }
  function setText(editor, text) {
    editor.focus();
    if (editor.tagName === 'TEXTAREA') {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(editor, text);
      editor.dispatchEvent(new Event('input', {bubbles: true}));
    } else {
      const selection = getSelection();
      const range = document.createRange(); range.selectNodeContents(editor); selection.removeAllRanges(); selection.addRange(range);
      if (!document.execCommand('insertText', false, text)) {
        editor.textContent = text;
        editor.dispatchEvent(new InputEvent('input', {bubbles: true, inputType: 'insertText', data: text}));
      }
    }
  }
  function currentComposerRoot() {
    const modern = all(document, '[data-testid="posting_modal_box"]').find(visible);
    if (modern) return modern;
    if (state.composer?.modern) {
      const dialogs = all(document, '[role="dialog"],.box_layout').filter(root => visible(root) &&
        root.querySelector('[data-testid="posting_base_screen_input_message"],[data-testid="posting_base_screen_next"],[data-testid="posting_preview_attachment_item"]'));
      const inner = dialogs.filter(root => !dialogs.some(other => other !== root && root.contains(other)));
      if (inner.length === 1) return inner[0];
    }
    const editor = state.composer?.editor;
    // Prefer the entire editor dialog over a small text/button container.
    const root = editor?.closest('[role="dialog"],.box_layout,#submit_post_box,[data-testid="post-composer"]') || state.composer?.root;
    return root?.isConnected && visible(root) ? root : null;
  }
  async function attachmentControl(kind) {
    const regex = kind === 'photo' ? /^(Фотография|Фото|Добавить фото|Прикрепить фото)$/u : /^(Музыка|Аудиозапись|Добавить музыку|Прикрепить музыку)$/u;
    const root = currentComposerRoot();
    let matches = control(root, regex).filter(visible);
    if (!matches.length) {
      const more = control(root, /^(Прикрепить|Ещё|Добавить вложение)$/u).filter(visible);
      if (more.length === 1) {
        await click(more[0]);
        await delay(250);
        // A menu can be portalled outside the editor. Only search explicit menus.
        matches = all(document, '[role="menu"],[role="listbox"]').flatMap(menu => control(menu, regex)).filter(visible);
      }
    }
    return one(matches, `кнопка ${kind === 'photo' ? 'Фото' : 'Музыка'} в редакторе публикации`);
  }
  function photoId(el) {
    for (const value of [el.dataset.photoId, el.dataset.id, el.getAttribute('href')]) {
      const match = (value || '').match(/(?:photo)?(-?\d+_\d+)(?:$|[?&#])/u);
      if (match) return match[1];
    }
    return null;
  }
  function nativePhotoCards(root) {
    const cards = new Map();
    for (const el of all(root, '[data-photo-id],[data-id],a[href*="photo"]')) {
      const id = photoId(el);
      if (!id?.startsWith(OWNER + '_') || !visible(el)) continue;
      const card = el.closest('[data-photo-id],.photos_choose_row,.photos_choose_photo,.photos_row') || el.closest('button') || el;
      if (!cards.has(id)) cards.set(id, {id, card});
    }
    // Modern VK cards expose no photo ID. The owner switch points to personal
    // photos only while the picker currently shows the community's photos.
    const ownerSwitch = root.querySelector('[data-testid="posting_photo_picker_switch_owner"]') ||
      all(root,'button,a,span,[role="button"]').find(el=>visible(el)&&normalize(el.textContent)==='К моим фото');
    if (state.communityContext && normalize(ownerSwitch?.textContent || '') === 'К моим фото') {
      let grid=all(root,'[data-testid="posting_photo_picker_photos_item"]');
      if(!grid.length) {
        const heading=all(root,'h2,h3,h4,span,div').find(el=>visible(el)&&normalize(el.textContent)==='Все фотографии');
        if(heading) {
          grid=all(root,'button,[role="button"],[role="checkbox"],label').filter(el=>visible(el)&&
            !!(heading.compareDocumentPosition(el)&Node.DOCUMENT_POSITION_FOLLOWING) &&
            !!el.querySelector('img,[style*="background-image"]') && !el.closest('a[href*="album"]') && !el.querySelector('a[href*="album"]'));
          grid=grid.filter(el=>!grid.some(inner=>inner!==el&&el.contains(inner)));
        }
      }
      grid.forEach((card, index) => {
        if (!visible(card)) return;
        const ids = [card, ...all(card, '[data-photo-id],[data-id],a[href*="photo"]')].map(photoId).filter(Boolean);
        if (ids.length) return; // Explicit IDs must pass the owner check above.
        const id = `community-grid:${index}`;
        cards.set(id, {id, card, nativeGrid: true});
      });
    }
    return [...cards.values()];
  }
  function nativePhotoPicker() {
    const roots = all(document, '[role="dialog"],.box_layout').filter(root => visible(root) &&
      root.dataset.testid !== 'dropdownactionsheet' && !root.querySelector('[data-testid="posting_base_screen_select_photo_vk"]') &&
      !root.contains(state.composer.editor) && !root.querySelector('[contenteditable="true"],[data-testid="posting_base_screen_next"],[data-testid="posting_submit_button"]') &&
      (root.querySelector('[data-photo-id],a[href*="photo"],a[href*="album"],[data-testid*="photo"],[data-testid*="album"]') ||
        /Прикрепление фотографии|Выбрать фотографии/iu.test(root.textContent) && root.querySelector('img,[style*="background-image"]')));
    const inner = roots.filter(root => !roots.some(other => other !== root && root.contains(other)));
    if (inner.length > 1) throw new Error('Открыто несколько окон выбора фотографии.');
    return inner[0];
  }
  async function loadPhotoGrid() {
    let started = Date.now();
    let stable = 0, previous = '';
    while (Date.now() - started < 30000) {
      started += await captchaGate();
      if (state.stopped) throw new Error('Остановлено пользователем.');
      const picker = nativePhotoPicker();
      const cards = picker ? nativePhotoCards(picker) : [];
      if (!cards.length) return cards;
      let scroll = cards[cards.length - 1].card.parentElement;
      while (scroll && !(scroll.scrollHeight > scroll.clientHeight + 2 && /auto|scroll/u.test(getComputedStyle(scroll).overflowY))) scroll = scroll.parentElement;
      if (!scroll) return cards;
      scroll.scrollTop = scroll.scrollHeight;
      scroll.dispatchEvent(new Event('scroll', {bubbles:true}));
      cards[cards.length - 1].card.scrollIntoView({block:'end'});
      await delay(700);
      const live = nativePhotoPicker();
      const loaded = live ? nativePhotoCards(live) : [];
      const signature = `${loaded.length}:${scroll.scrollHeight}`;
      stable = signature === previous ? stable + 1 : 0;
      previous = signature;
      if (stable >= 4) return loaded;
    }
    const picker = nativePhotoPicker();
    return picker ? nativePhotoCards(picker) : [];
  }
  function photoImageKeys(root) {
    const images=[...(root.matches?.('img,[style*="background-image"]')?[root]:[]),...all(root,'img,[style*="background-image"]')];
    const keys=[];
    for(const image of images) {
      const urls=[image.currentSrc,image.getAttribute('src'),...(image.style.backgroundImage||'').matchAll(/url\(["']?([^"')]+)["']?\)/gu)].map(value=>typeof value==='string'?value:value?.[1]).filter(Boolean);
      for(const raw of urls) {try{const url=new URL(raw,location.href);if(/^https?:$/u.test(url.protocol))keys.push(url.origin+url.pathname);}catch{}}
    }
    return [...new Set(keys)];
  }
  function nativePhotoPreviews(root) {
    if (!root) return [];
    const candidates = all(root, '[data-attachment-type="photo"],.page_preview_photo,[data-testid="primary-attachment-photo"],[data-testid="post-editor-photo"],[data-testid="photo-attachment"],[data-testid="posting_preview_attachment_item"],[data-testid="posting_attachment_item"]')
      .filter(el => el.dataset.testid !== 'posting_attachment_item' || !!el.querySelector('[data-testid="posting_attachment_photo_item_remove"]'))
      .filter(visible).filter(el => !el.querySelector('video,[data-attachment-type="video"]'));
    if(!candidates.length) {
      for(const remove of control(root,/^Удалить(?: (?:фото(?:графию)?|вложение))?$/iu).filter(visible)) {
        let parent=remove.parentElement;
        for(let depth=0;parent && parent!==root && depth<5;depth++,parent=parent.parentElement) {
          if(parent.matches('[data-audio-id],[data-testid*="audio"],[data-azvk-audio]') || parent.querySelector('video,audio,[data-audio-id],[data-testid*="audio"],[data-azvk-audio],a[href*="/audio"]'))break;
          if(parent.querySelector('img,[style*="background-image"]')) {candidates.push(parent);break;}
        }
      }
    }
    if(!candidates.length && state.photoAttached && state.photoSelectionVerified===state.photo?.id && state.photoEvidence?.length) {
      for(const image of all(root,'img,[style*="background-image"]').filter(visible)) {
        if(image.closest('[data-azvk-audio],[data-audio-id],[data-testid*="audio"]'))continue;
        if(photoImageKeys(image).some(key=>state.photoEvidence.includes(key))) {
          const identified=image.closest('[data-photo-id],[data-id],a[href*="photo"]');
          candidates.push(identified && root.contains(identified)?identified:image);
        }
      }
    }
    return [...new Set(candidates)].filter(el => !candidates.some(other => other !== el && other.contains(el)))
      .filter(el => {
        const ids = [el, ...all(el, '[data-photo-id],[data-id],a[href*="photo"]')].map(photoId).filter(Boolean);
        return !ids.length || ids.every(id => state.photo.nativeGrid ? id.startsWith(OWNER + '_') : id === state.photo.id);
      });
  }
  async function attachPhoto() {
    state.stage = 'choose photo from VK';
    const root = currentComposerRoot();
    if (!root) throw new Error('Редактор VK закрыт. Откройте сообщество и нажмите «Исправлено — повторить».');
    let existing = all(root, '[data-testid="posting_base_screen_select_from_vk"]').map(el => el.closest('button,[role="button"]') || el).filter(visible);
    if(!existing.length)existing=control(root,/^Выбрать из (?:ВКонтакте|VK|ВК)$/iu).filter(visible);
    await click(existing.length ? one(existing, 'выбор фото из VK') : await attachmentControl('photo'));
    const photoOption = await until(() => {
      const exact = all(document, '[data-testid="posting_base_screen_select_photo_vk"]').filter(visible)
        .map(el => el.closest('button,[role="button"]') || el);
      if (exact.length) return one(exact, 'пункт «Фото VK»');
      const named=control(document,/^Фото\s*(?:VK|ВК)$/iu).filter(visible);
      if(named.length)return one(named,'пункт «Фото VK»');
      const menus = all(document, '[role="menu"],[data-testid="dropdownactionsheet"]').filter(visible);
      const options = menus.flatMap(menu => control(menu, /^(Фото VK|Фотография|Фотографии|Фото)$/u)).filter(visible);
      return options.length ? one(options, 'пункт «Фото VK»') : null;
    }, 'пункт «Фото VK»');
    await click(photoOption);
    let picker = await until(nativePhotoPicker, 'окно выбора фотографии из VK');
    const group = control(picker,{test:isCommunityName}).filter(visible);
    if (group.length === 1) { await click(group[0]); await delay(400); }
    let cards = await until(() => {
      const current = nativePhotoPicker();
      const loaded = current ? nativePhotoCards(current) : [];
      return loaded.length ? loaded : null;
    }, 'фотографии сообщества в общем списке Фото VK');
    cards = await loadPhotoGrid();
    if (!cards.length) throw new Error('Список фотографий VK исчез после прокрутки.');
    const chosen = cards[Math.floor(Math.random() * cards.length)];
    state.photo = {id: chosen.id, nativeGrid: !!chosen.nativeGrid,
      url: chosen.nativeGrid ? null : `${location.origin}/photo${chosen.id}`};
    log(`В Фото VK выбрана фотография сообщества ${chosen.nativeGrid ? 'из общей сетки' : chosen.id} из ${cards.length} загруженных, без открытия альбомов.`);
    const checkbox = chosen.card.querySelector('input[type="checkbox"]');
    const livePicker = nativePhotoPicker();
    if (livePicker && all(livePicker, 'input[type="checkbox"]:checked').some(el => !chosen.card.contains(el))) {
      throw new Error('В выборе VK уже отмечено другое вложение. Снимите его перед повтором.');
    }
    if (!checkbox?.checked) await click(checkbox && visible(checkbox) ? checkbox : chosen.card);
    if (checkbox) await until(() => {
      const live = nativePhotoPicker();
      const selected = live && nativePhotoCards(live).find(item => item.id === chosen.id)?.card;
      return selected?.querySelector('input[type="checkbox"]')?.checked || selected?.getAttribute('aria-selected') === 'true';
    }, 'отмеченная фотография сообщества');
    const after = nativePhotoPicker();
    if (after) {
      const done = await until(() => {
        const live = nativePhotoPicker();
        if (!live) return null;
        const buttons = control(live, /^(Выбрать фотографии|Прикрепить|Добавить|Готово|Выбрать)(?:\s*\(?\d+\)?)?$/u).filter(visible);
        return buttons.length ? one(buttons, 'кнопка «Выбрать фотографии»') : null;
      }, 'кнопка «Выбрать фотографии»');
      await click(done);
    }
    let missingSince;
    await until(() => {
      const current = currentComposerRoot();
      if (!current) {
        missingSince ??= Date.now();
        if (Date.now() - missingSince > 3000) throw new Error('Редактор VK исчез после выбора фотографии. Пост не отправлен.');
        return false;
      }
      missingSince = null;
      const error = all(current, '[role="alert"],[data-testid*="error"]').filter(visible).map(el => normalize(el.textContent))
        .find(text => /ошиб|не удалось|не поддерж|слишком|превыш/iu.test(text));
      if (error) throw new Error(`VK не прикрепил фото: ${error}`);
      return !nativePhotoPicker() && nativePhotoPreviews(current).length === 1;
    }, 'прикреплённая фотография из VK', 30000);
    state.photoAttached = true;
    state.photoSelectionVerified = state.photo.id;
    state.photoEvidence=nativePhotoPreviews(currentComposerRoot()).flatMap(photoImageKeys);
    log('Оригинальная фотография сообщества прикреплена из VK без скачивания и повторной загрузки.');
  }
  function photoAttachments(root) {
    if (!state.photoAttached || !state.photoSelectionVerified || state.photoSelectionVerified !== state.photo?.id) return [];
    return nativePhotoPreviews(root);
  }
  function audioAttachments(root) {
    if (root.querySelector('[data-testid="posting_audio_search_audio_input"]')) return [];
    const summaries = all(root,'[data-testid="posting_audio_select_audio_selected"]').filter(visible);
    if (summaries.length) {
      if (summaries.length !== 1 || state.audioSelectionVerified !== state.audio.id) return [];
      const summary = summaries[0];
      const id = rowAudioId(summary);
      if (id && id !== state.audio.id) return [];
      const clone = summary.cloneNode(true);
      for (const el of all(clone,'button,[data-testid="posting_audio_unselect_audio"]')) el.remove();
      const walker = document.createTreeWalker(clone, NodeFilter.SHOW_TEXT);
      const parts = [];
      while (walker.nextNode()) if (normalize(walker.currentNode.textContent)) parts.push(walker.currentNode.textContent);
      const text = normalize(parts.join(' ')).toLocaleLowerCase('ru');
      const expected = normalize(`${state.audio.title} ${state.audio.artist}`).toLocaleLowerCase('ru');
      return text === expected || (state.audio.duration && text === `${expected} ${state.audio.duration}`) ? summaries : [];
    }
    const items = audioRows(root);
    const outer = items.filter(row => !items.some(other => other !== row && other.contains(row)));
    if(outer.length === 1 && matchesAudio(outer[0],state.audio)) {outer[0].dataset.azvkAudio='true';return outer;}
    if(state.audioSelectionVerified!==state.audio.id)return [];
    const semantic=[];
    for(const remove of control(root,/^Удалить(?: (?:аудиозапись|музыку|песню|трек|вложение))?$/iu).filter(visible)) {
      let parent=remove.parentElement;
      for(let depth=0;parent && parent!==root && depth<6;depth++,parent=parent.parentElement) {
        const metadata=audioMetadata(parent);
        if(normalize(metadata.title).toLocaleLowerCase('ru')===normalize(state.audio.title).toLocaleLowerCase('ru') &&
            normalize(metadata.artist).toLocaleLowerCase('ru')===normalize(state.audio.artist).toLocaleLowerCase('ru') &&
            (!metadata.duration || !state.audio.duration || metadata.duration===state.audio.duration)) {
          parent.dataset.azvkAudio='true';semantic.push(parent);break;
        }
      }
    }
    return [...new Set(semantic)].length===1?[...new Set(semantic)]:[];
  }
  function audioRows(root) {
    const known=all(root,'[data-audio-id],.audio_row[data-full-id],[data-testid="posting_audio_audio_track_row"],[data-testid="music-cell"]');
    const semantic=all(root,'[role="button"],[role="option"],label').filter(row=>
      row.querySelectorAll('input[type="checkbox"],[role="checkbox"]').length===1 && /\b\d{1,3}:\d{2}\b/u.test(row.textContent));
    return [...new Set([...known,...semantic])].filter(visible);
  }
  function rowAudioId(row) {
    const elements = [row, ...all(row, '[data-audio-id],[data-full-id],[data-track-id],[data-id],input[value]')];
    for (const el of elements) {
      for (const value of [el.dataset.audioId, el.dataset.fullId, el.dataset.trackId, el.dataset.id, el.getAttribute('value')]) {
        if (/^-?\d+_\d+$/u.test(value || '')) return value;
      }
    }
    return null;
  }
  function matchesAudio(row, audio) {
    const id = rowAudioId(row);
    if (id) return id === audio.id;
    const {title,artist,duration}=audioMetadata(row);
    return !!audio.title && !!audio.artist && title.toLocaleLowerCase('ru') === audio.title.toLocaleLowerCase('ru') &&
      artist.toLocaleLowerCase('ru') === audio.artist.toLocaleLowerCase('ru') && (!audio.duration || duration === audio.duration);
  }
  function selectedAudioRow(picker) {
    const matches = audioRows(picker).filter(row => matchesAudio(row, state.audio));
    const outer = matches.filter(row => !matches.some(other => other !== row && other.contains(row)));
    return outer[0];
  }
  function searchAudioRows(picker) {
    const rows = audioRows(picker);
    const outer = rows.filter(row => !rows.some(other => other !== row && other.contains(row)));
    const unique = new Map();
    for (const row of outer) {
      const audio = audioMetadata(row);
      if (!audio.title || !audio.artist || isExcludedAudio(audio)) continue;
      const key = audio.id || normalize(`${audio.title} ${audio.artist} ${audio.duration || ''}`).toLocaleLowerCase('ru');
      if (!unique.has(key)) unique.set(key,row);
    }
    return [...unique.values()];
  }
  function firstSearchAudio(picker) {
    return searchAudioRows(picker)[0];
  }
  function artistMatches(credit,artistName=settings.artist) {
    const artist = artistName.replace(/[.*+?^${}()|[\]\\]/gu,'\\$&');
    const boundary = '(?:[,;&/]|\\bfeat\\.?|\\bft\\.?)';
    return new RegExp(`(?:^|${boundary})\\s*${artist}\\s*(?=$|${boundary})`,'iu').test(normalize(credit));
  }
  function isExcludedAudio(audio) {
    return /^не кота бот(?:\s|$)/u.test(normalizedSongTitle(audio.title)) && artistMatches(audio.artist,'Три слога');
  }
  function songTitleForComparison(title) {
    const original=normalize(title);
    const artist=normalize(settings.artist).replace(/[.*+?^${}()|[\]\\]/gu,'\\$&').replace(/\s+/gu,'\\s+');
    const withoutPrefix=original.replace(new RegExp(`^${artist}(?:\\s*[-–—:|]\\s*|\\s+)`,'iu'),'');
    const withoutSuffix=withoutPrefix.replace(new RegExp(`\\s*[-–—:|]\\s*${artist}$`,'iu'),'');
    return withoutSuffix.trim()||original;
  }
  function firstBandSearchAudio(picker) {
    return searchAudioRows(picker)
      .find(row => {
        const audio = audioMetadata(row);
        return songSimilarity(songTitleForComparison(state.songTitle), songTitleForComparison(audio.title)) > 0 &&
          artistMatches(audio.artist);
      });
  }
  function audioMetadata(row) {
    const walker=document.createTreeWalker(row,NodeFilter.SHOW_TEXT),parts=[];
    while(walker.nextNode()) {
      const control=walker.currentNode.parentElement?.closest('button');
      if(control && control!==row)continue;
      const text=normalize(walker.currentNode.textContent);
      if(text && !/^\d{1,3}:\d{2}$/u.test(text) && text!=='E')parts.push(text);
    }
    const artistLinks=all(row,'a[href]').filter(a=>{try{return /^\/artist(?:\/|$)/u.test(new URL(a.href,location.href).pathname);}catch{return false;}});
    return {id: rowAudioId(row),
      title: normalize(row.querySelector('[data-testid="music-cell-title"],[data-testid="MusicTrackRow_Title"],.audio_row__title_inner,.audio_row__title')?.textContent)||parts[0]||'',
      artist: normalize(row.querySelector('[data-testid="music-cell-artists"],[data-testid="MusicTrackRow_Authors"],.audio_row__performer')?.textContent)||
        (artistLinks.length?artistLinks.map(a=>normalize(a.textContent)).join(', '):normalize(parts.slice(1).join(' '))),
      duration: row.textContent.match(/\b\d{1,3}:\d{2}\b/u)?.[0]};
  }
  function musicPicker() {
    const searches = all(document, '[data-testid="posting_audio_search_audio_input"]').filter(visible);
    if (searches.length === 1) return searches[0].closest('[role="dialog"],.box_layout');
    const dialogs = all(document, '[role="dialog"],.box_layout').filter(root => visible(root) &&
      !root.contains(state.composer.editor) && root.querySelector('input,.audio_row,[data-audio-id]'));
    // Nested popup wrappers are one picker; retain the innermost container.
    return one(dialogs.filter(root => !dialogs.some(inner => inner !== root && root.contains(inner))), 'выбор музыки');
  }
  async function attachAudio() {
    state.stage = 'attach music';
    await click(await attachmentControl('audio'));
    await delay(500);
    const picker = musicPicker();
    const community = control(picker,{test:isCommunityName}).filter(el=>visible(el) &&
      (el.tagName!=='A' || new URL(el.href,location.href).pathname.replace(/\/$/u,'')===PATH));
    if (community.length === 1) await click(community[0]);
    const search = one(all(picker, 'input').filter(el => (el.dataset.testid === 'posting_audio_search_audio_input' || /поиск|найти/iu.test(el.placeholder || el.getAttribute('aria-label') || '')) && visible(el)), 'поиск в выборе музыки');
    const communityTracks=[];
    if(state.audio?.id?.startsWith(OWNER+'_'))communityTracks.push({...state.audio});
    const communitySource=state.communityContext && control(picker,/^К моей музыке$/iu).some(visible);
    if(communitySource && !normalize(search.value)) {
      try {
        const initial=await until(()=>{const rows=searchAudioRows(picker);return rows.length?rows:null;},'аудиозаписи сообщества',3000);
        communityTracks.push(...initial.map(audioMetadata));
      } catch(error) {if(state.stopped)throw error;}
    }
    const searchFor = async query => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(search, query);
      search.dispatchEvent(new Event('input', {bubbles:true}));
      await delay(1200);
      state.audioSearch={query:search.value,communitySource,communityTracks:communityTracks.slice(0,50),rows:searchAudioRows(picker).slice(0,50).map(audioMetadata)};
    };
    let row;
    if (normalize(state.songTitle)) {
      const artistPattern=normalize(settings.artist).replace(/[.*+?^${}()|[\]\\]/gu,'\\$&');
      const includesArtist=new RegExp(`(?:^|[^\\p{L}\\p{N}])${artistPattern}(?=$|[^\\p{L}\\p{N}])`,'iu').test(normalize(state.songTitle));
      const query=includesArtist?state.songTitle:`${settings.artist} ${state.songTitle}`.trim();
      log(`Ищу песню: ${query}.`);
      await searchFor(query);
      try { row = await until(() => firstBandSearchAudio(picker), `песня исполнителя ${settings.artist} в поиске`, 10000); }
      catch (error) {
        if (state.stopped) throw error;
        log('Песня с названием из документа не найдена. Ищу только по исполнителю.');
      }
    }
    if (!row) {
      log(`Ищу случайную песню исполнителя ${settings.artist}.`);
      await searchFor(settings.artist);
      try {
        const candidates = await until(() => {
          const matches = searchAudioRows(picker).filter(item => artistMatches(audioMetadata(item).artist));
          return matches.length ? matches : null;
        }, `песни исполнителя ${settings.artist}`, 10000);
        row = candidates[Math.floor(Math.random() * candidates.length)];
      }
      catch (error) {
        if (state.stopped) throw error;
        const warning = `Исполнитель «${settings.artist}» не найден. Проверьте правильность написания. Пробую случайный трек из аудиозаписей сообщества «${NAME}».`;
        log(warning);
        await message({type:'artistWarning',batchId:state.batch?.id,artist:settings.artist}).catch(error=>log('Уведомление: '+error.message));
        await searchFor('');
        const candidates = await until(() => {
          const matches = searchAudioRows(picker).filter(item => communityTracks.some(track=>
            (track.id && rowAudioId(item)===track.id) || matchesAudio(item,track)));
          return matches.length ? matches : null;
        }, 'аудиозаписи сообщества для резервного трека (проверьте, что они доступны)', 10000);
        row = candidates[Math.floor(Math.random() * candidates.length)];
        log('Выбираю случайный трек из подтверждённых аудиозаписей сообщества.');
      }
    }
    const chosen = audioMetadata(row);
    state.sourceAudio = {...state.audio};
    state.audio = {...chosen, id: chosen.id || `search-result:${crypto.randomUUID()}`};
    log(`Выбрана песня из поиска: ${chosen.artist} — ${chosen.title}.`);
    const selection = row.querySelector('[data-testid="posting_audio_audio_track_selected_icon"],input[type="checkbox"],[role="checkbox"]');
    if (selection) {
      if (!selection.checked && selection.getAttribute('aria-checked')!=='true') await click(visible(selection) ? selection : row);
      await until(() => {
        const current = selectedAudioRow(picker);
        const selected=current?.querySelector('[data-testid="posting_audio_audio_track_selected_icon"],input[type="checkbox"],[role="checkbox"]');
        return selected?.checked || selected?.getAttribute('aria-checked')==='true' ||
          current?.getAttribute('aria-selected') === 'true';
      }, 'отмеченная песня');
    } else {
      const add = [...control(row, /^(Добавить|Прикрепить|Выбрать|Добавить аудиозапись)$/u), ...all(row, '.audio_row__action_add')];
      await click(one(add, 'добавление выбранной песни'));
    }
    state.audioSelectionVerified = state.audio.id;
    const done = control(picker, /^(Прикрепить|Готово|Сохранить)$/u).filter(visible);
    if (done.length === 1) await click(done[0]);
    await until(() => audioAttachments(currentComposerRoot()).length === 1, 'прикреплённая песня сообщества');
    log('Песня сообщества прикреплена.');
  }
  async function advanceComposer() {
    if (!state.composer.modern) return;
    const next = all(currentComposerRoot(), '[data-testid="posting_base_screen_next"]').find(visible) || control(currentComposerRoot(),/^Далее$/u).find(visible);
    if (!next) return;
    state.stage = 'next posting screen';
    await click(next);
    await until(() => !next.isConnected || !visible(next), 'следующий шаг формы публикации');
    await delay(300);
  }
  function authorVerified(root) {
    const known=all(root,'[data-testid*="author"],[data-testid*="publisher"],[data-testid*="owner"],.post_from_group,.submit_post_from');
    const semantic=all(root,'[aria-label]').filter(el=>/автор|имени/iu.test(el.getAttribute('aria-label')));
    const controls = [...new Set([...known,...semantic])]
      .filter(el=>visible(el) && !/coowners|coauthors/u.test(el.dataset.testid || '') && !/соавтор/iu.test(label(el)));
    if (controls.length) return controls.some(el => {
      const owner = el.getAttribute('data-owner-id');
      if (owner) return owner === OWNER;
      return isCommunityName(el.textContent) || isCommunityName(label(el).replace(/^(?:Автор(?: публикации)?|От имени)\s*:?\s*/iu,'')) ||
        all(el, 'a[href]').some(a => new URL(a.href, location.href).pathname.replace(/\/$/u,'') === PATH);
    });
    // Modern group publishing has no author selector. Its target is fixed by
    // the community admin Create block that opened this same posting dialog.
    return state.communityContext && state.composer?.modern && location.pathname.replace(/\/$/u,'') === PATH &&
      (root.dataset.testid === 'posting_modal_box' && !!root.querySelector('[data-testid="posting_submit_button"]') ||
        root.matches('[role="dialog"],.box_layout') &&
        control(root,/^(Опубликовать|Добавить в очередь|Запланировать)$/u).some(visible));
  }
  function parseSongs(html) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const songs = [];
    let song;
    if (!doc.querySelector('h1,h2,h3,h4,h5,h6')) {
      // Google Docs exports include styles. Reject login/error forms as before.
      if (!doc.querySelector('style') || doc.querySelector('form,input[type="password"]')) return [];
      const read = block => {
        const clone = block.cloneNode(true);
        for (const br of all(clone,'br')) br.replaceWith(doc.createTextNode('\n'));
        for (const p of all(clone,'p')) p.after(doc.createTextNode('\n'));
        return clone.textContent.replace(/\u00a0/gu,' ').trim();
      };
      const paragraphs = all(doc.body,'p').filter(p=>!p.closest('li')).map(read);
      const nativeItems = all(doc.body,'ol > li,ul > li').filter(li=>!li.parentElement.closest('li')).map(read).filter(Boolean);
      let parts = nativeItems;
      if (!parts.length) {
        const items = [];
        let item = null;
        for (const line of paragraphs.join('\n').split('\n')) {
          const marker = line.match(/^\s*(?:\d+\s*[.)-]|-)\s+(.+)$/u);
          if (marker) {
            if (item !== null) items.push(item.trim());
            item = marker[1];
          } else if (item !== null) item += '\n'+line;
        }
        if (item !== null) items.push(item.trim());
        parts = items.filter(Boolean);
      }
      if (!parts.length) {
        const groups = paragraphs.join('\n').split(/\n[ \t]*\n+/u).map(part=>part.trim()).filter(Boolean);
        parts = groups.length > 1 ? groups : paragraphs.filter(Boolean);
      }
      return parts.length ? [{title:'',text:parts.join('\n\n'),parts}] : [];
    }
    for (const block of all(doc.body, 'h1,h2,h3,h4,h5,h6,p')) {
      if (/^H[1-6]$/u.test(block.tagName)) {
        const title = normalize(block.textContent);
        song = title ? {title, lines: []} : null;
        if (song) songs.push(song);
      } else if (song) {
        const clone = block.cloneNode(true);
        for (const br of all(clone, 'br')) br.replaceWith(doc.createTextNode('\n'));
        song.lines.push(clone.textContent.replace(/\u00a0/gu, ' ').trim());
      }
    }
    return songs.map(({title, lines}) => {
      const text = lines.join('\n').trim();
      return {title, text, parts: text.split(/\n[ \t]*\n+/u).map(part => part.trim()).filter(Boolean)};
    }).filter(song => song.text);
  }
  function chooseSongExcerpt(html, random = Math.random, position = state.batch?.completed || 0) {
    const songs = parseSongs(html);
    if (!songs.length) throw new Error('В документе не найден текст. Проверьте доступ и структуру документа.');
    if (settings.documentInOrder) {
      const entries = songs.flatMap(song=>(song.parts.length ? song.parts : [song.text]).map(text=>({title:song.title,text})));
      const entry = entries[Math.max(0,Math.floor(position)) % entries.length];
      return {title:entry.title,text:`${entry.text}\n\n${NAME}${entry.title ? ' - '+entry.title : ''}`};
    }
    const song = songs[Math.floor(random() * songs.length)];
    const verse = song.parts.length ? song.parts[Math.floor(random() * song.parts.length)] : song.text;
    return {title: song.title, text: `${verse}\n\n${NAME}${song.title ? ' - '+song.title : ''}`};
  }
  function normalizedSongTitle(title) {
    return normalize(title).toLocaleLowerCase('ru').replace(/ё/gu, 'е')
      .replace(/(?:альбомная|альбомный|сингловая|сингловый|album|single)\s*(?:версия|version)?/giu, ' ')
      .replace(/(?:версия|version)\s*\d{4}/giu, ' ')
      .replace(/[^а-яa-z0-9]+/gu, ' ').trim().replace(/\s+/gu, ' ');
  }
  function songSimilarity(wanted, candidate) {
    const a = normalizedSongTitle(wanted), b = normalizedSongTitle(candidate);
    if (!a || !b) return 0;
    if (a === b) return 1;
    const left = new Set(a.split(' ')), right = new Set(b.split(' '));
    const common = [...left].filter(word => right.has(word)).length;
    const overlap = common / Math.max(left.size, right.size);
    if (overlap >= 0.6) return overlap * 0.95;
    const row = Array.from({length: b.length + 1}, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      let diagonal = row[0]; row[0] = i;
      for (let j = 1; j <= b.length; j++) {
        const previous = row[j];
        row[j] = Math.min(row[j] + 1, row[j - 1] + 1, diagonal + (a[i - 1] === b[j - 1] ? 0 : 1));
        diagonal = previous;
      }
    }
    const similarity = 1 - row[b.length] / Math.max(a.length, b.length);
    return similarity >= 0.75 ? similarity * 0.9 : 0;
  }
  function matchingCommunityAudio(audios, title) {
    let best = null, bestScore = 0;
    for (const audio of audios) {
      const score = songSimilarity(title, audio.title);
      if (score > bestScore) { best = audio; bestScore = score; }
    }
    return best;
  }
  function parseQuotes(html, source, reference) {
    const url = new URL(source);
    if (url.origin !== 'https://ru.wikiquote.org' || !url.pathname.startsWith('/wiki/')) return [];
    const doc = new DOMParser().parseFromString(html,'text/html');
    const topic = normalize(doc.querySelector('#firstHeading')?.textContent || '').toLocaleLowerCase('ru');
    const wanted = normalize(reference).toLocaleLowerCase('ru');
    const quotes = [];
    for (const table of doc.querySelectorAll('.mw-parser-output table.q')) {
      const textCell = table.querySelector('.q-text td:last-child');
      const authorCell = table.querySelector('.q-author td:last-child');
      if (!textCell) continue;
      const authorLink = authorCell?.querySelector('a');
      let author = authorCell && /^\s*—/u.test(authorCell.textContent)
        ? normalize(authorLink?.textContent || authorCell.textContent.replace(/^\s*—\s*/u,'').split(',')[0]) : '';
      if (authorLink?.getAttribute('href')) {
        const authorUrl = new URL(authorLink.getAttribute('href'),url);
        if (authorUrl.origin !== url.origin || !authorUrl.pathname.startsWith('/wiki/')) author = '';
      }
      if (/неизвест|аноним|источник|народная|пословица/iu.test(author) || author.length>180) author = '';
      const clone = textCell.cloneNode(true);
      for (const el of clone.querySelectorAll('sup,.reference,.mw-editsection')) el.remove();
      for (const br of clone.querySelectorAll('br')) br.replaceWith(doc.createTextNode('\n'));
      const text = clone.textContent.replace(/\u00a0/gu,' ').trim();
      if (!text || text.length>3000) continue;
      if (!wanted || (!topic.includes(wanted) && !text.toLocaleLowerCase('ru').includes(wanted))) continue;
      quotes.push({text,author,source:url.href});
    }
    return quotes;
  }
  function appendExtraSignature(text) {
    return settings.extraSignature ? `${text}\n\n${settings.extraSignature}` : text;
  }
  async function preparePostText() {
    state.songTitle = null;
    if (settings.textMode === 'manual') return appendExtraSignature(`${settings.customText}\n\n${NAME}`);
    if (settings.textMode === 'quote') {
      let quotes = [];
      for (const search of [false,true]) {
        const result = await message({type:'quotes',batchId:state.batch?.id,search});
        quotes = (result.pages || []).flatMap(page=>parseQuotes(page.html,page.url,settings.quoteReference));
        if (quotes.length) break;
      }
      if (!quotes.length) throw new Error('Не найдена цитата по этой теме. Попробуйте другое слово или фразу.');
      const quote = quotes[Math.floor(Math.random()*quotes.length)];
      log(`Цитата${quote.author ? ': '+quote.author : ''}; источник: ${quote.source}`);
      return appendExtraSignature(`${quote.text}${quote.author ? '\n\n— '+quote.author : ''}\n\nИсточник: ${quote.source}`);
    }
    const result = await message({type: 'lyrics',batchId:state.batch?.id});
    const prepared = chooseSongExcerpt(result.html);
    state.songTitle = prepared.title;
    return appendExtraSignature(prepared.text);
  }
  function diagnostics(error = '') {
    const scope = currentComposerRoot() || document;
    return {version: AZVK.version, time: new Date().toISOString(), stage: state.stage, error,
      batch:state.batch ? {id:state.batch.id,amount:state.batch.amount,completed:state.batch.completed,intervalSeconds:state.batch.intervalSeconds,postingPlan:state.batch.postingPlan} : null,
      plannedAt:state.plannedAt,captchaPaused:!!state.captchaPaused,verification:state.verification,audioSearch:state.audioSearch,
      attachmentCheck:state.attachmentCheck,photoEvidence:state.photoEvidence,
      composerImages:currentComposerRoot()?photoImageKeys(currentComposerRoot()).slice(0,20):[],
      queueScan:state.queueScan,
      scheduledPostHeaders:scheduledPosts(document).slice(0,40).map(post=>({id:post.id,
        header:normalize(post.querySelector('.post_header,[data-testid="post-header"],.post_date')?.textContent||'').slice(0,180),
        date:pendingPostDate(post)})),
      dateInputs:all(document,'input[type="date"],input[type="time"],input[type="datetime-local"],input[data-testid*="date"],input[data-testid*="time"]').filter(visible)
        .map(el=>({type:el.type,testid:el.dataset.testid,value:el.value,placeholder:el.placeholder})),
      page: location.origin + location.pathname + location.hash,
      photo: state.photo?.id, audio: state.audio?.id, sourceAudio: state.sourceAudio,
      songTitle: state.songTitle, settings, community:{owner:OWNER,path:PATH,name:NAME},
      composerConnected: !!state.composer?.root?.isConnected,
      liveComposerFound: !!currentComposerRoot(), photoSelectionVerified: state.photoSelectionVerified,
      sourcePhoto: state.sourcePhoto,
      photoGrid: all(document, '[data-testid="posting_photo_picker_photos_item"]').filter(visible).slice(0,50)
        .map(el => ({photoId:photoId(el),selected:el.getAttribute('aria-selected'),
          checked:el.querySelector('input[type="checkbox"]')?.checked,
          image:el.querySelector('img')?.getAttribute('src'),testids:all(el,'[data-testid]').map(child=>child.dataset.testid)})),
      photoPickerControls: all(document, '[role="dialog"],.box_layout').filter(visible).map(root => ({
        testid: root.dataset.testid, controls: all(root,'button,[role="button"],a,input').filter(visible).slice(0,50)
          .map(el => ({testid:el.dataset.testid,label:label(el).slice(0,100),photoId:photoId(el),href:el.getAttribute('href')}))})),
      communityContext: state.communityContext, photoAttached: state.photoAttached, audioSelectionVerified: state.audioSelectionVerified,
      controls: all(scope, 'button,[role="button"],[role="menuitem"],input,[contenteditable="true"]').filter(visible).slice(0,100).map(el => ({
        tag: el.tagName, role: el.getAttribute('role'), testid: el.dataset.testid,
        id: el.id, label: label(el).slice(0,90), accept: el.getAttribute('accept')})),
      fileInputs: all(document,'input[type="file"]').map(el=>({id:el.id,testid:el.dataset.testid,accept:el.accept,
        inComposer:!!currentComposerRoot()?.contains(el)})),
      menus: all(document,'[role="menu"],[role="dialog"],[data-testid="dropdownactionsheet"]')
        .filter(visible).map(root=>({role:root.getAttribute('role'),testid:root.dataset.testid,
          labels:all(root,'span,button,[role="menuitem"]').filter(visible).map(el=>label(el).slice(0,80)).slice(0,35)})),
      audioRows: audioRows(scope).slice(0,30).map(row=>({id:rowAudioId(row),testid:row.dataset.testid,
        label:normalize(row.textContent).slice(0,130),checked:row.querySelector('input[type="checkbox"]')?.checked})),
      testids: [...new Set(all(scope, '[data-testid]').map(el => el.dataset.testid))].slice(0,150), logs: state.logs};
  }

  const MOSCOW='Europe/Moscow';
  function dateParts(timestamp) {
    return Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:MOSCOW,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'})
      .formatToParts(new Date(timestamp)).filter(part=>part.type!=='literal').map(part=>[part.type,part.value]));
  }
  function moscowDate(year,month,day,hour,minute) {
    const value=Date.UTC(year,month-1,day,hour-3,minute);
    const p=dateParts(value);
    if(Number(p.year)!==year||Number(p.month)!==month||Number(p.day)!==day||Number(p.hour)!==hour||Number(p.minute)!==minute) return null;
    return value;
  }
  function parsePostDate(text,now=Date.now()) {
    const normalized=normalize(text).toLocaleLowerCase('ru');
    const today=dateParts(now);
    let match=normalized.match(/(?:^|\D)(\d{1,2})[./](\d{1,2})[./](\d{4}).*?(\d{1,2}):(\d{2})/u);
    if(match) return moscowDate(+match[3],+match[2],+match[1],+match[4],+match[5]);
    const months=['янв','фев','мар','апр','ма','июн','июл','авг','сен','окт','ноя','дек'];
    match=normalized.match(/(\d{1,2})\s+([а-яё]+)(?:\s+(\d{4}))?(?:\s*г\.?)?\s*(?:в|,)?\s*(\d{1,2}):(\d{2})/u);
    if(match) {
      const month=months.findIndex(name=>match[2].startsWith(name))+1;
      if(!month) return null;
      let year=Number(match[3]||today.year);
      let value=moscowDate(year,month,+match[1],+match[4],+match[5]);
      if(!match[3] && value!==null && value<now-60000) value=moscowDate(year+1,month,+match[1],+match[4],+match[5]);
      return value;
    }
    match=normalized.match(/(сегодня|завтра|послезавтра).*?(\d{1,2}):(\d{2})/u);
    if(match) {
      const value=moscowDate(+today.year,+today.month,+today.day,+match[2],+match[3]);
      return value===null?null:value+({сегодня:0,завтра:1,послезавтра:2}[match[1]])*86400000;
    }
    return null;
  }
  function pendingPostDate(post) {
    const times=all(post,'time[datetime],[data-scheduled-at],[data-publish-date]');
    for(const el of times) {
      const raw=el.getAttribute('datetime')||el.dataset.scheduledAt||el.dataset.publishDate;
      const value=/^\d+$/u.test(raw||'') ? Number(raw)*(raw.length<=10?1000:1) : Date.parse(raw);
      if(Number.isFinite(value)) return value;
    }
    const labels=all(post,'[data-testid="post_date_block_preview"],.post_date,[data-testid*="schedule-date"],.post_header,[data-testid="post-header"]');
    for(const el of labels) {const value=parsePostDate(el.textContent);if(value!==null)return value;}
    return parsePostDate(post.textContent);
  }
  function scheduledPosts(root) {
    const posts=all(root,`[data-testid="post"],.wall_item,[id^="post${OWNER}_"],[data-post-id^="${OWNER}_"]`).filter(visible);
    if(!posts.length) {
      for(const button of control(root,/^Опубликовать сейчас$/u).filter(visible)) {
        let parent=button.parentElement;
        for(let depth=0;parent && parent!==document.body && depth<14;depth++,parent=parent.parentElement) {
          if(control(parent,/^Опубликовать сейчас$/u).filter(visible).length>1)break;
          if(pendingPostDate(parent)!==null) {posts.push(parent);break;}
        }
      }
    }
    return posts.filter(post=>!posts.some(other=>other!==post && other.contains(post)));
  }
  function pendingRoot() {
    const root=all(document,'[data-testid="scheduled-posts"],#page_wall_posts,[data-testid="feed-items"],.wall_posts,#wall_postponed').find(visible);
    if(root)return root;
    if(location.pathname===`/wall${OWNER}` && new URLSearchParams(location.search).get('postponed')==='1') return document.body;
    return null;
  }
  async function openPending() {
    if(location.pathname===`/wall${OWNER}` && new URLSearchParams(location.search).get('postponed')==='1') return until(pendingRoot,'список отложенных записей');
    const tab=await until(()=>{
      const matches=all(document,'button,a,[role="tab"],[role="button"]').filter(el=>visible(el)&&/^Отложенные(?: посты)?(?:\s*\(?\d+\)?)?$/u.test(label(el)));
      return matches.length ? one(matches,'вкладка «Отложенные»') : null;
    },'вкладка «Отложенные»');
    await click(tab);await delay(700);
    return until(pendingRoot,'список отложенных записей');
  }
  async function latestPendingDate(onPost) {
    state.stage='read scheduled posts';
    let root=await openPending();
    const seen=new Set();
    const counts=all(document,'h1,h2,h3,[role="tab"][aria-selected="true"],.ui_tab_sel').filter(visible)
      .map(el=>label(el).match(/^Отложенные(?: посты| записи)?\s*\(?(\d+)\)?$/iu)?.[1]).filter(value=>value!==undefined).map(Number);
    const expectedCount=counts.length ? Math.max(...counts) : null;
    let latest=null,stable=0,signature='',started=Date.now(),changedAt=started;
    while(Date.now()-started<120000) {
      const paused=await captchaGate();started+=paused;changedAt+=paused;
      const posts=scheduledPosts(root);
      for(const post of posts) {
        const value=pendingPostDate(post);
        if(onPost)onPost(post,value);
        if(value===null) throw new Error('Не удалось прочитать дату отложенной записи. Нужна диагностика формата VK.');
        latest=latest===null?value:Math.max(latest,value);
        seen.add(post.id || post.getAttribute('data-post-id') || `${value}:${normalize(post.textContent)}`);
      }
      if(!posts.length && (all(root,'[data-testid="empty_wall"]').some(visible) || /нет отложенных|отложенных (?:записей|постов) нет|пока нет|нет записей|отложенные посты\s*0(?:\D|$)/iu.test(root.textContent))) return null;
      const more=control(root,/^(Показать ещё|Показать еще|Ещё|Еще)$/u).filter(visible);
      const scrollAreas=[];
      let scroll=root;
      while(scroll) {
        if(scroll.scrollHeight>scroll.clientHeight+2 && /auto|scroll/u.test(getComputedStyle(scroll).overflowY)) {scrollAreas.push(scroll);break;}
        scroll=scroll.parentElement;
      }
      const page=document.scrollingElement;
      if(page && !scrollAreas.includes(page))scrollAreas.push(page);
      if(more.length===1 && !more[0].disabled && more[0].getAttribute('aria-disabled')!=='true') await click(more[0]);
      else {
        // Reach the footer/loading sentinel, advancing through virtualized lists.
        for(const area of scrollAreas) {
          const viewport=area.clientHeight || innerHeight;
          const top=Math.min(area.scrollHeight,area.scrollTop+Math.max(400,viewport*0.9));
          if(area===page)window.scrollTo({top,behavior:'instant'});
          else area.scrollTop=top;
          area.dispatchEvent(new Event('scroll',{bubbles:true}));
        }
        window.dispatchEvent(new Event('scroll'));
      }
      await delay(700);
      root=pendingRoot()||root;
      const positions=scrollAreas.map(area=>`${Math.round(area.scrollTop)}:${area.scrollHeight}:${area.clientHeight}`);
      const loading=all(root.parentElement || root,'[aria-busy="true"],[role="progressbar"],.loading,.page_loading,.wall_more_loading,[data-testid*="loading"],[data-testid*="loader"],[data-testid*="spinner"]').some(visible);
      const atBottom=scrollAreas.every(area=>area.scrollTop+(area.clientHeight || innerHeight)>=area.scrollHeight-3);
      const current=`${scheduledPosts(root).length}:${root.scrollHeight}:${latest}:${positions.join('|')}:${loading}`;
      if(current===signature && atBottom && !loading && !more.length)stable++;
      else {stable=0;changedAt=Date.now();}
      signature=current;
      const loadedPosts=Math.max(seen.size,scheduledPosts(root).length);
      state.queueScan={latest,loadedPosts,expectedCount,atBottom,loading,positions};
      if(stable>=6 && Date.now()-changedAt>=5000 && (expectedCount===null || loadedPosts>=expectedCount)) {if(latest===null)throw new Error('Не удалось определить, пуст ли список «Отложенные».');return latest;}
    }
    throw new Error('Список «Отложенные» не закончил загрузку. Дата последней записи не подтверждена.');
  }
  function setField(input,value) {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,value);
    input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}));
  }
  const CALENDAR_MONTHS=['январь','февраль','март','апрель','май','июнь','июль','август','сентябрь','октябрь','ноябрь','декабрь'];
  function calendarMonth(root) {
    const labels=[root.getAttribute('aria-label'),...all(root,'[aria-label],caption,[aria-live],span').filter(visible).flatMap(el=>[el.getAttribute('aria-label'),el.textContent])];
    for(const text of labels) {
      const match=normalize(text).toLocaleLowerCase('ru').match(/^(январь|февраль|март|апрель|май|июнь|июль|август|сентябрь|октябрь|ноябрь|декабрь)\s*(\d{4})(?:\s*г\.?)?$/u);
      if(match)return {year:+match[2],month:CALENDAR_MONTHS.indexOf(match[1])+1};
    }
    return null;
  }
  function calendarDayCells(root) {
    const cells=new Map();
    for(const node of all(root,'[aria-label],span')) {
      const text=normalize(node.getAttribute('aria-label')||node.textContent);
      if(!/(?:^|,\s*)\d{1,2}\s+[а-яё]+(?:\s+\d{4})?(?:\s*г\.?)?$/iu.test(text))continue;
      const cell=node.closest('button,[role="button"],[role="gridcell"],[tabindex]');
      if(cell && root.contains(cell) && visible(cell))cells.set(cell,text);
    }
    return [...cells].map(([cell,text])=>({cell,text}));
  }
  function calendarPopup() {
    const roots=all(document,'[role="dialog"],[role="grid"]').filter(visible)
      .filter(root=>calendarMonth(root)&&calendarDayCells(root).length);
    // Retain the dialog rather than a nested day grid, so time controls are included.
    return roots.find(root=>!roots.some(other=>other!==root && other.contains(root)));
  }
  function scheduleSummary(root) {
    if(!root)return null;
    const old=all(root,'[data-testid="posting_postponed_button"],[data-testid="posting_postponed_cell_title"]').find(visible);
    if(old)return old.closest('button,[role="button"]')||old;
    const buttons=all(root,'button,[role="button"]').filter(el=>visible(el)&&parsePostDate(label(el))!==null);
    return buttons.length===1?buttons[0]:null;
  }
  async function selectCalendarDate(timestamp) {
    const target=dateParts(timestamp),wanted=+target.year*12+(+target.month-1);
    let calendar=calendarPopup();
    for(let step=0;step<120;step++) {
      const view=calendarMonth(calendar);
      if(!view)throw new Error('Не удалось прочитать месяц и год календаря VK.');
      const current=view.year*12+(view.month-1);
      if(current===wanted)break;
      const direction=current<wanted?/^Следующий месяц/iu:/^Предыдущий месяц/iu;
      await click(one(control(calendar,direction),'стрелка месяца календаря'));
      calendar=await until(()=>{const live=calendarPopup(),value=live&&calendarMonth(live);return value && value.year*12+value.month-1!==current ? live : null;},'обновлённый месяц календаря');
    }
    const view=calendarMonth(calendar);
    if(view.year!==+target.year||view.month!==+target.month)throw new Error('Нужная дата слишком далеко от открытого месяца.');
    const dayPattern=new RegExp(`(?:^|[,\\s])${+target.day}\\s+([а-яё]+)(?:\\s+${target.year})?(?:\\s*г\\.?)?$`,'iu');
    const monthRoots=['январ','феврал','март','апрел','ма','июн','июл','август','сентябр','октябр','ноябр','декабр'];
    const days=calendarDayCells(calendar).filter(({cell})=>!cell.disabled&&cell.getAttribute('aria-disabled')!=='true')
      .filter(({text})=>{const match=text.match(dayPattern);return match&&match[1].toLocaleLowerCase('ru').startsWith(monthRoots[+target.month-1]);}).map(({cell})=>cell);
    await click(one(days,'день публикации в календаре'));await delay(250);
    let root=currentComposerRoot();
    let summary=scheduleSummary(root);
    const time=`${target.hour}:${target.minute}`;
    if(!normalize(summary?.textContent).includes(time)) {
      calendar=calendarPopup();
      if(!calendar) {await click(one([scheduleSummary(root)],'дата публикации'));calendar=await until(calendarPopup,'календарь времени');}
      for(const [count,value,name] of [[24,+target.hour,'час'],[60,+target.minute,'минута']]) {
        const selects=all(calendar,'select').filter(select=>select.options.length===count && [...select.options].every(option=>/^\d{1,2}$/u.test(option.value)));
        if(selects.length===1) {
          const select=selects[0],option=[...select.options].find(option=>+option.value===value);
          Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(select,option.value);
          select.dispatchEvent(new Event('input',{bubbles:true}));select.dispatchEvent(new Event('change',{bubbles:true}));await captchaGate();
        } else {
          const inputs=all(calendar,'input').filter(visible).filter(el=>/^\d{1,2}$/u.test(el.value));
          if(inputs.length===2) {
            await setField(inputs[count===24?0:1],String(value).padStart(2,'0'));
            inputs[count===24?0:1].blur();await captchaGate();continue;
          }
          const combos=all(calendar,'[role="combobox"]').filter(visible).filter(el=>/^\d{1,2}$/u.test(normalize(el.textContent)));
          if(combos.length!==2)throw new Error('Не удалось определить часы и минуты календаря VK.');
          await click(combos[count===24?0:1]);
          const option=await until(()=>{
            const choices=all(document,'[role="option"]').filter(visible).filter(el=>+normalize(el.textContent)===value);
            return choices.length ? one(choices,name+' в списке времени') : null;
          },name+' в списке времени');await click(option);
        }
      }
      await delay(250);root=currentComposerRoot();
      summary=scheduleSummary(root);
    }
    await until(()=>parsePostDate(scheduleSummary(currentComposerRoot())?.textContent)===timestamp,'выбранная дата и время на кнопке VK');
    // Close the popover by toggling its own date button, without submitting.
    if(calendarPopup()) {await click(one([scheduleSummary(root)],'закрытие календаря'));await delay(150);}
    const queue=all(currentComposerRoot(),'[data-testid="posting_postponed_publish_button"]').filter(visible);
    return one(queue.length?queue:control(currentComposerRoot(),/^Добавить в очередь$/iu),'кнопка «Добавить в очередь»');
  }
  async function prepareScheduledSubmission(timestamp) {
    state.stage='schedule date';
    let root=currentComposerRoot();
    const options=control(root,/^(Запланировать|Отложить|Запланировать публикацию)$/u).filter(visible);
    const dateButtons=scheduleSummary(root)?[scheduleSummary(root)]:[];
    const schedule=dateButtons.length ? one(dateButtons,'дата публикации') : options.length ? one(options,'кнопка планирования') : one(all(root,'button,[role="button"]').filter(el=>visible(el)&&/запланировать|время публикации|дата публикации/iu.test(el.getAttribute('aria-label')||el.getAttribute('title')||'')),'настройка даты публикации');
    await click(schedule);
    const dateRoot=await until(()=>calendarPopup() || all(document,'[role="dialog"],.box_layout').filter(visible)
      .filter(el=>el.querySelector('input[type="date"],input[type="datetime-local"],input[placeholder*="дд"],input[placeholder*="ДД"],input[data-testid*="date"]'))
      .find(el=>!all(el,'[role="dialog"],.box_layout').some(inner=>inner.querySelector('input[type="date"],input[type="datetime-local"],input[placeholder*="дд"],input[placeholder*="ДД"],input[data-testid*="date"]'))),'выбор даты отложенной записи');
    if(calendarPopup()) {
      const button=await selectCalendarDate(timestamp),p=dateParts(timestamp);
      log(`Дата публикации: ${p.day}.${p.month}.${p.year} ${p.hour}:${p.minute} (Москва).`);return button;
    }
    const p=dateParts(timestamp),day=`${p.year}-${p.month}-${p.day}`,time=`${p.hour}:${p.minute}`;
    const expected=[];
    const combined=all(dateRoot,'input[type="datetime-local"]').filter(visible);
    if(combined.length) {
      const input=one(combined,'дата и время');setField(input,`${day}T${time}`);expected.push([input,`${day}T${time}`]);
    }
    else {
      const dates=all(dateRoot,'input[type="date"],input[placeholder*="дд"],input[placeholder*="ДД"],input[data-testid*="date"]').filter(visible);
      const date=one(dates,'поле даты'),dateValue=date.type==='date'?day:`${p.day}.${p.month}.${p.year}`;setField(date,dateValue);expected.push([date,dateValue]);
      await captchaGate();
      const times=all(dateRoot,'input[type="time"],input[placeholder*="чч"],input[placeholder*="ЧЧ"],input[data-testid*="time"]').filter(visible);
      const clock=one(times,'поле времени');setField(clock,time);expected.push([clock,time]);
    }
    await delay(300);await captchaGate();
    if(expected.some(([input,value])=>!input.isConnected || input.value!==value)) throw new Error('VK изменил введённую дату или время. Запись не отправлена.');
    const save=control(dateRoot,/^(Сохранить|Выбрать|Готово)$/u).filter(visible);
    if(save.length) {await click(one(save,'сохранение даты'));await delay(300);root=currentComposerRoot();}
    else root=dateRoot;
    const final=one(control(root,/^(Запланировать|Отложить|Запланировать публикацию)$/u),'подтверждение отложенной записи');
    if(final.disabled) throw new Error('VK не принял дату публикации.');
    log(`Дата публикации: ${p.day}.${p.month}.${p.year} ${time} (Москва).`);
    return final;
  }
  async function runBatch(batch) {
    if(state.batchRunning) throw new Error('Партия уже выполняется в этой вкладке.');
    if (batch.settings && batch.community) configure(batch.settings,batch.community);
    state.batchRunning=true;state.batch=batch;state.batchStopped=false;state.stopped=false;state.captchaPaused=false;
    const heartbeat=setInterval(()=>message({type:'batchHeartbeat',batchId:batch.id}).catch(()=>{}),30000);
    try {
      await captchaGate();
      const latest=Object.hasOwn(batch,'queueDate') ? batch.queueDate : await latestPendingDate();
      const plan=AZVK.postingPlan(latest,settings,batch);
      state.batch.postingPlan=plan;
      if(batch.waitBeforeNext) {
        state.stage='batch interval';
        let remaining=batch.intervalSeconds*1000;
        while(remaining>0) {await captchaGate();const chunk=Math.min(remaining,200);await delay(chunk);remaining-=chunk;}
      }
      for(let completed=batch.completed;completed<batch.amount;completed++) {
        if(state.batchStopped) throw new Error('Остановлено пользователем.');
        const planned=AZVK.postingSlot(plan,completed);
        state.plannedAt=planned;
        const result=await run({automatic:true,scheduledAt:planned});
        if(!result?.success) throw new Error(result?.error||'Отложенная запись не подтверждена.');
        await message({type:'batchProgress',batchId:batch.id,completed:completed+1,lastDate:planned,unconfirmed:!!result.unconfirmed});
        state.batch.completed=completed+1;state.batch.lastDate=planned;
        if(completed+1<batch.amount) {
          state.stage='batch interval';
          let remaining=batch.intervalSeconds*1000;
          while(remaining>0) {
            await captchaGate();if(state.batchStopped)throw new Error('Остановлено пользователем.');
            const chunk=Math.min(remaining,200);await delay(chunk);remaining-=chunk;
          }
        }
      }
    } catch(error) {
      if(state.stopped || state.batchStopped)return;
      log('Партия остановлена: '+error.message);panel();
      try {await message({type:'diagnostic',data:diagnostics(error.message),download:true,batchId:batch.id});}catch{}
      try {await message({type:'batchError',batchId:batch.id,error:error.message});}catch{}
    } finally {clearInterval(heartbeat);state.batchRunning=false;state.batch=null;state.captchaPaused=false;}
  }
  async function run(options) {
    if (!['vk.ru','vk.com'].includes(location.hostname)) throw new Error('Откройте выбранное сообщество.');
    if (state.running) throw new Error('Публикация уже выполняется.');
    state.running = true; state.stopped = false; state.logs = []; state.composer = null;
    state.scheduleRunId = options.scheduleRunId || null;
    state.photoAttached = false; state.audioSelectionVerified = null; state.communityContext = false;
    state.photo = null;
    state.photoEvidence=[];state.attachmentCheck=null;
    state.audio = null;
    state.sourceAudio = null;
    state.audioSearch=null;
    state.songTitle = null;
    state.photoSelectionVerified = null; state.sourcePhoto = null;
    const oldPanel = document.getElementById('tri-sloga-extension-panel');
    if (oldPanel) oldPanel.style.display = 'none';
    let jobId, outcome = {success: false, error: 'Публикация не завершена.'};
    try {
      const claim = await message({type: 'claim'}); jobId = claim.jobId;
      log('Запуск в вашей текущей вкладке VK.');
      state.stage = 'login';
      const pageState=AZVK.inspectCommunityPage((state.batch?.settings||settings).communityUrl||location.href);
      if(pageState.status==='login' || (!pageState.publish && !all(document, '#top_profile_link,#l_pr,[data-testid="header-profile-menu-button"]').some(visible))) {
        throw new Error('Войдите в VK в этой вкладке, затем нажмите «Исправлено — повторить».');
      }
      if (state.batch?.settings && state.batch?.community) configure(state.batch.settings,state.batch.community);
      else {
        const saved = await AZVK.loadSettings();
        configure(saved,AZVK.resolveCommunity(saved.communityUrl));
      }
      if (location.pathname.replace(/\/$/u,'') !== PATH) throw new Error('Откройте выбранное сообщество.');
      if (composerCandidates().length) throw new Error('Уже открыт черновик. Завершите или закройте его перед запуском.');
      let text = '';
      if (!settings.noText) {
        state.stage = 'song text'; text = await preparePostText();
        log(state.songTitle ? `Текст подготовлен: ${state.songTitle}.` : 'Текст подготовлен.');
      } else log('Без текста: чтение документа пропущено.');
      if (!settings.noAudio) await collectMedia();
      else log('Без аудио: выбор музыки пропущен.');
      state.stage = 'open composer';
      const composer = await openComposer({unattended: !!options.scheduleRunId || !!options.scheduledAt}); await captchaGate();
      if (!settings.noText) setText(composer.editor, text);
      await attachPhoto(); await advanceComposer();
      if (!settings.noAudio) await attachAudio();
      state.stage = 'verify';
      const root = currentComposerRoot();
      const audioCount=settings.noAudio?0:audioAttachments(root).length,photoCount=photoAttachments(root).length;
      state.attachmentCheck={photos:photoCount,audio:audioCount,audioRequired:!settings.noAudio};
      if (photoCount !== 1 || (!settings.noAudio && (audioCount !== 1 || isExcludedAudio(state.audio)))) throw new Error(`Вложения не удалось проверить: фото — ${photoCount}, аудио — ${audioCount}. Пост оставлен в редакторе.`);
      if (!options.automatic) { log('Пост подготовлен. Проверьте автора и вложения, затем опубликуйте в VK вручную.'); return; }
      if (!authorVerified(root)) throw new Error(`Не удалось подтвердить автора «${NAME}». Пост оставлен в редакторе. Проверьте автора; отправьте диагностику для настройки.`);
      if (state.stopped) throw new Error('Остановлено пользователем.');
      const submit=options.scheduledAt ? await prepareScheduledSubmission(options.scheduledAt) : one(control(root, /^Опубликовать$/u), 'кнопка публикации');
      await message({type: 'beginPublish', jobId, photo: state.photo.id, audio: state.audio?.id || null,scheduledAt:options.scheduledAt,batchId:state.batch?.id});
      if (state.stopped) throw new Error('Остановлено пользователем. Проверьте стену перед новой попыткой.');
      state.stage = 'publish';state.verification=null;
      const alerts='[role="alert"],.box_error,.posting_error,[data-testid*="posting_error"]';
      const previousAlerts=new Map(all(document,alerts).map(el=>[el,{text:normalize(el.textContent),visible:visible(el)}]));
      await click(submit);
      log(options.scheduledAt ? 'Публикация отправлена один раз. Жду закрытия редактора…' : 'Публикация отправлена один раз. Проверяю результат…');
      try {
        if(options.scheduledAt) {
          await until(()=>{
            const failure=all(document,alerts).find(el=>{
              const text=normalize(el.textContent),previous=previousAlerts.get(el);
              return visible(el) && text && (!previous?.visible || previous.text!==text) &&
                (el.matches('.box_error,.posting_error,[data-testid*="posting_error"]') || /ошиб|не удалось|не добавлен|невозможно|уже занят|лимит|попробуйте позже|failed|error/iu.test(text));
            });
            if(failure)throw new Error('VK: '+normalize(failure.textContent));
            return !currentComposerRoot();
          },'закрытие редактора после планирования',20000);
          state.verification={accepted:true,method:'editor-closed',scheduledAt:options.scheduledAt};
        } else await until(() => all(document, '[data-testid="post"],.wall_item').find(post =>
          visible(post) && post.textContent.includes(text.split('\n')[0])), 'новая публикация на стене', 20000);
      } catch (verificationError) {
        state.verification={...state.verification,error:verificationError.message};
        if(options.scheduledAt)throw verificationError;
        throw new Error('Результат отправки не подтверждён. Проверьте стену и «Отложенные»: пост мог появиться. Повторная отправка заблокирована.');
      }
      await message({type: 'completePublish', jobId});
      log(options.scheduledAt ? 'Пост сохранён в «Отложенные».' : 'Пост опубликован на стене сообщества.');
      outcome = {success: true};
    } catch (error) { outcome = {success: false, error: error.message}; log('Остановлено: ' + error.message); panel(); }
    finally {
      try { await message({type: 'diagnostic', data: diagnostics(state.logs.at(-1))}); } catch { /* Log remains visible. */ }
      if (jobId) { try { await message({type: 'release', jobId}); } catch { /* Lease expires. */ } }
      state.running = false;
      if (options.scheduleRunId) {
        try { await message({type: 'scheduleResult', runId: options.scheduleRunId, ...outcome}); } catch { /* Watchdog reports an interrupted job. */ }
      }
    }
    return outcome;
  }

  globalThis.TriSloga = {configure,parseQuotes,preparePostText,artistMatches,firstBandSearchAudio,run, photoCandidates, audioCandidates, composerCandidates, parseSongs, chooseSongExcerpt,
    songSimilarity, matchingCommunityAudio, state, openComposer,
    creationMenuItems, musicPicker, matchesAudio, attachAudio, attachPhoto, nativePhotoCards, currentComposerRoot, audioAttachments, photoAttachments, authorVerified,
    parsePostDate,pendingPostDate,latestPendingDate,prepareScheduledSubmission,runBatch,captchaGate,captchaVisible,dateParts,scheduledPosts};
  chrome.runtime.onMessage.addListener((options, sender, reply) => {
    if (sender.id !== chrome.runtime.id) return;
    if(options.type==='inspectPending') {
      try { configure(options.batch.settings,options.batch.community); }
      catch (error) {reply({ok:false,error:error.message});return;}
      if(location.pathname!==`/wall${OWNER}` || new URLSearchParams(location.search).get('postponed')!=='1') {reply({ok:false,error:'Открыта другая страница отложенных записей.'});return;}
      state.batch=options.batch;state.stopped=false;state.batchStopped=false;state.captchaPaused=false;
      const heartbeat=setInterval(()=>message({type:'batchHeartbeat',batchId:options.batch.id}).catch(()=>{}),20000);
      (async()=>{
        try {
          const checkingPost=!!options.text || options.verifyDateOnly===true;
          let found=checkingPost ? false : undefined;
          const observed=[];
          const latest=await latestPendingDate((post,date)=>{
            const textMatches=options.text ? normalize(post.textContent).includes(normalize(options.text)) : options.verifyDateOnly===true ? true : undefined;
            if(textMatches && date===options.date)found=true;
            if(observed.length<60)observed.push({id:post.id,date,textMatches});
          });
          reply({ok:true,latest,found,verification:{expectedText:options.text,expectedDate:options.date,observed}});
        } catch(error) {
          try {await message({type:'diagnostic',data:diagnostics(error.message),download:!options.text && !options.verifyDateOnly && !state.stopped,batchId:options.batch.id});}catch{}
          reply({ok:false,error:error.message});
        } finally {clearInterval(heartbeat);state.batch=null;}
      })();return true;
    }
    if(options.type==='captchaResume') {
      if(options.batchId!==state.batch?.id || !state.captchaPaused) {reply({ok:false,error:'Нет CAPTCHA для продолжения.'});return;}
      if(captchaVisible()) {reply({ok:false,error:'CAPTCHA ещё видна. Сначала решите её во вкладке VK.'});return;}
      state.captchaPaused=false;
      message({type:'batchCaptcha',batchId:state.batch.id,paused:false}).catch(()=>{});
      reply({ok:true});return;
    }
    if(options.type==='batchStop') {
      if(options.batchId && options.batchId!==state.batch?.id) {reply({ok:false,error:'Устаревшая партия.'});return;}
      state.batchStopped=true;state.stopped=true;reply({ok:true});return;
    }
    if(options.type==='batchStart') {
      if(state.batchRunning || state.running) {reply({ok:false,error:'Партия уже выполняется.'});return;}
      reply({ok:true});runBatch(options.batch);return;
    }
    if (options.type === 'stop') {
      if (!options.scheduleRunId || options.scheduleRunId === state.scheduleRunId) state.stopped = true;
      reply({ok: true}); return;
    }
    if (options.type !== 'start') return;
    if (state.running) { reply({ok: false, error: 'Публикация уже выполняется.'}); return; }
    reply({ok: true});
    run(options).catch(error => { panel(); log('Остановлено: ' + error.message); });
  });
})();
