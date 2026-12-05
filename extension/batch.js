// Finite batches run in the VK page; persisted checkpoints survive popup closure.
let batchQueue = Promise.resolve();
const batchSerial = task => {
  const next = batchQueue.then(task); batchQueue = next.catch(() => {}); return next;
};
async function batchNotify(error) {
  await chrome.action.setBadgeText({text:'!'});
  await chrome.action.setBadgeBackgroundColor({color:'#d93025'});
  try { await chrome.notifications.create('tri-sloga-error', {type:'basic',iconUrl:'icon.png',
    title:'AZ_vk_poster — партия приостановлена',message:error,priority:2}); } catch {}
}
async function batchTab(settings,community) {
  const tabs = await chrome.tabs.query({url:['https://vk.ru/*','https://vk.com/*']});
  const matches = tab => AZVK.matchesCommunity(tab.url || '',settings,community);
  const tab = tabs.find(t=>t.active && matches(t)) || tabs.find(matches);
  return tab ? chrome.tabs.update(tab.id,{active:true}) : chrome.tabs.create({url:settings.communityUrl,active:true});
}
async function readPendingPage(batch,check={}) {
  if (!batch.community?.owner) throw new Error('Не определено сообщество для проверки очереди.');
  const wallPath = `/wall${batch.community.owner}`;
  const tab=await chrome.tabs.create({url:`${batch.community.origin}${wallPath}?postponed=1`,active:false});
  try {
    await batchSerial(async()=>{
      const {batch:current}=await chrome.storage.local.get('batch');
      if(!current?.enabled || current.id!==batch.id)throw new Error('Партия остановлена.');
      await chrome.storage.local.set({batch:{...current,inspectionTabId:tab.id}});
    });
    const deadline=Date.now()+45000;
    let ready=false;
    while(Date.now()<deadline) {
      try {
        await chrome.tabs.get(tab.id);
        const [probe]=await chrome.scripting.executeScript({target:{tabId:tab.id},func:wallPath=>
          location.pathname===wallPath && new URLSearchParams(location.search).get('postponed')==='1' && !!document.body,args:[wallPath]});
        if(probe?.result) {ready=true;break;}
      }catch{}
      await new Promise(resolve=>setTimeout(resolve,500));
    }
    if(!ready)throw new Error('Страница «Отложенные посты» не загрузилась. Проверьте VK и VPN.');
    await chrome.scripting.executeScript({target:{tabId:tab.id},files:['config.js','content.js']});
    const response=await chrome.tabs.sendMessage(tab.id,{type:'inspectPending',batch,...check});
    if(!response?.ok)throw new Error(response?.error||'Не удалось прочитать «Отложенные посты».');
    return response;
  } finally {
    await batchSerial(async()=>{
      const {batch:current}=await chrome.storage.local.get('batch');
      if(current?.id===batch.id)await chrome.storage.local.set({batch:{...current,inspectionTabId:null}});
    });
    try {await chrome.tabs.remove(tab.id);}catch{}
  }
}
async function waitForCommunityPage(tab,batchId,settings,{timeoutMs=45000,pollMs=500}={}) {
  const started=Date.now();let last={status:'loading'},scriptError='';
  while(Date.now()-started<timeoutMs) {
    const {batch}=await chrome.storage.local.get('batch');
    if(!batch?.enabled || batch.id!==batchId)throw new Error('Партия остановлена.');
    try {
      const info=await chrome.tabs.get(tab.id);
      const [probe]=await chrome.scripting.executeScript({target:{tabId:tab.id},func:AZVK.inspectCommunityPage,args:[settings.communityUrl]});
      if(!probe?.result?.status)throw new Error('Проверка страницы не вернула состояние.');
      last={...probe.result,tabStatus:info.status};scriptError='';
    } catch(error) {scriptError=error.message;}
    await batchSerial(async()=>{
      const {batch:current}=await chrome.storage.local.get('batch');
      if(current?.enabled && current.id===batchId)await chrome.storage.local.set({batch:{...current,
        startupDiagnostic:{stage:'community readiness',time:new Date().toISOString(),elapsedMs:Date.now()-started,...last,scriptError}}});
    });
    if(last.status==='ready' && !scriptError)return last;
    if(last.status==='login')throw new Error('VK просит войти в аккаунт. Войдите во вкладке сообщества и нажмите «Исправлено — повторить».');
    if(last.status==='captcha')throw new Error('VK показывает CAPTCHA при открытии сообщества. Решите её во вкладке VK и нажмите «Исправлено — повторить».');
    await new Promise(resolve=>setTimeout(resolve,pollMs));
  }
  if(scriptError)throw new Error('Не удалось прочитать вкладку VK: '+scriptError);
  if(last.status==='unrecognized')throw new Error('VK открылся, но интерфейс сообщества не распознан. Найденные элементы страницы сохранены в диагностике.');
  if(last.status==='wrong-page')throw new Error('Вместо сообщества открыта другая страница: '+last.url);
  throw new Error('Страница сообщества не готова за 45 секунд. Состояние вкладки сохранено в диагностике.');
}
async function batchLaunch(id) {
  try {
    const {batch:startingBatch} = await chrome.storage.local.get('batch');
    if (!startingBatch?.enabled || startingBatch.id !== id) return;
    const settings = startingBatch.settings || await AZVK.loadSettings();
    const tab = await batchTab(settings,startingBatch.community);
    const allowed = await batchSerial(async()=>{
      const {batch} = await chrome.storage.local.get('batch');
      if (!batch?.enabled || batch.id !== id) return false;
      await chrome.storage.local.set({batch:{...batch,tabId:tab.id}}); return true;
    });
    if (!allowed) return;
    await waitForCommunityPage(tab,id,settings);
    const [resolved]=await chrome.scripting.executeScript({target:{tabId:tab.id},func:AZVK.resolveCommunity,args:[settings.communityUrl]});
    if (!resolved?.result?.owner) throw new Error('Не удалось определить сообщество.');
    const [injected]=await chrome.scripting.executeScript({target:{tabId:tab.id},files:['config.js','content.js']});
    await batchSerial(async()=>{
      const {batch}=await chrome.storage.local.get('batch');
      if(batch?.enabled && batch.id===id)await chrome.storage.local.set({batch:{...batch,settings,community:resolved.result,documentId:injected?.documentId||null}});
    });
    const {batch:currentBatch}=await chrome.storage.local.get('batch');
    const queue=await readPendingPage(currentBatch);
    await batchSerial(async()=>{
      const {batch}=await chrome.storage.local.get('batch');
      if (!batch?.enabled || batch.id!==id) return;
      const postingPlan=AZVK.postingPlan(queue.latest,settings,batch);
      const nextBatch={...batch,postingPlan};
      await chrome.storage.local.set({batch:nextBatch});
      const response=await chrome.tabs.sendMessage(tab.id,{type:'batchStart',batch:{...nextBatch,queueDate:queue.latest}});
      if (!response?.ok) throw new Error(response?.error || 'Не удалось запустить партию.');
    });
  } catch(error) {
    await batchSerial(async()=>{
      const {batch}=await chrome.storage.local.get('batch');
      if(batch?.id===id && batch.enabled) {
        await chrome.storage.local.set({batch:{...batch,running:false,needsFix:true,error:error.message}});
        await batchNotify(error.message);
        if(typeof downloadDiagnostics==='function')await downloadDiagnostics(error.message,id);
      }
    });
  }
}
const UNCONFIRMED_WARNING='Последняя отправка не подтверждена: запись могла попасть в «Отложенные». Партия остановлена без повторной отправки. Можно начать новую партию; её даты будут прочитаны из VK.';
async function finishUnconfirmedBatch(force=false) {
  const {batch,publicationAttempt,activeJob}=await chrome.storage.local.get(['batch','publicationAttempt','activeJob']);
  if(publicationAttempt?.status==='unconfirmed' && publicationAttempt.batchId===batch?.id && batch.unconfirmed &&
      !Object.hasOwn(batch,'awaitingApproval') && !batch.stopped && batch.completed+1<batch.amount) {
    await chrome.storage.local.set({batch:{...batch,awaitingApproval:true}});return false;
  }
  if(publicationAttempt?.status!=='pending' || publicationAttempt.batchId!==batch?.id ||
      !Number.isFinite(publicationAttempt.scheduledAt) || (!force && batch.enabled && batch.running))return false;
  await chrome.storage.local.set({publicationAttempt:{...publicationAttempt,status:'unconfirmed'},
    batch:{...batch,enabled:false,running:false,captcha:false,needsFix:false,done:false,unconfirmed:true,
      awaitingApproval:!batch.stopped && batch.completed+1<batch.amount,error:UNCONFIRMED_WARNING}});
  if(activeJob?.id===publicationAttempt.jobId)await chrome.storage.local.remove('activeJob');
  return true;
}
async function batchCommand(message,sender) {
  if(message.type==='batchStatus') return batchSerial(async()=>{
    await finishUnconfirmedBatch();return chrome.storage.local.get(['batch','publicationAttempt','settings']);
  });
  if(message.type==='pendingInspect') {
    const {batch}=await chrome.storage.local.get('batch');
    if(!batch?.enabled||batch.id!==message.batchId||batch.tabId!==sender.tab?.id)throw new Error('Устаревший сеанс партии.');
    return readPendingPage(batch,{text:message.text,date:message.date,verifyDateOnly:message.verifyDateOnly===true});
  }
  if(message.type==='batchApprove') {
    const id=await batchSerial(async()=>{
      const {batch,publicationAttempt,activeJob}=await chrome.storage.local.get(['batch','publicationAttempt','activeJob']);
      if(!batch?.awaitingApproval || batch.running || batch.id!==message.batchId ||
          publicationAttempt?.status!=='unconfirmed' || publicationAttempt.batchId!==batch.id ||
          publicationAttempt.jobId!==message.attemptId || !Number.isFinite(publicationAttempt.scheduledAt) ||
          publicationAttempt.scheduledAt<=(batch.lastDate||0))throw new Error('Нет этой отправки для подтверждения. Обновите окно расширения.');
      if(activeJob?.expires>Date.now())throw new Error('Предыдущая попытка ещё завершается.');
      await chrome.storage.local.set({publicationAttempt:{...publicationAttempt,status:'published',confirmedByUser:true},
        batch:{...batch,completed:batch.completed+1,lastDate:publicationAttempt.scheduledAt,enabled:true,running:true,
          awaitingApproval:false,unconfirmed:false,needsFix:false,stopped:false,error:'',waitBeforeNext:true}});
      await chrome.action.setBadgeText({text:''});return batch.id;
    });
    batchLaunch(id);return chrome.storage.local.get('batch');
  }
  if(message.type==='batchStart') {
    const settings=AZVK.normalizeSettings(message.settings || await AZVK.loadSettings());
    const amount=Number(message.amount), intervalSeconds=Number(message.intervalSeconds);
    if(!Number.isInteger(amount)||amount<1||amount>1000) throw new Error('Количество: целое число от 1 до 1000.');
    if(!Number.isFinite(intervalSeconds)||intervalSeconds<1||intervalSeconds>86400) throw new Error('Интервал: от 1 до 86400 секунд.');
    const id=await batchSerial(async()=>{
      await finishUnconfirmedBatch();
      const {batch,publicationAttempt,activeJob}=await chrome.storage.local.get(['batch','publicationAttempt','activeJob']);
      if(batch?.enabled) throw new Error('Сначала остановите или завершите текущую партию.');
      if(activeJob?.expires>Date.now()) throw new Error('Предыдущая попытка ещё завершается.');
      if(publicationAttempt?.status==='pending') throw new Error('Предыдущая отправка не подтверждена. Проверьте «Отложенные» и повторите через кнопку исправления.');
      const id=crypto.randomUUID();
      await chrome.storage.local.set({settings,batch:{id,enabled:true,running:true,settings,amount,intervalSeconds,completed:0,lastDate:null,error:''},
        schedule:{enabled:false}});
      await chrome.alarms.clear('tri-sloga-publish');await chrome.alarms.clear('tri-sloga-watchdog');
      await chrome.action.setBadgeText({text:''}); return id;
    });
    batchLaunch(id);return chrome.storage.local.get('batch');
  }
  if(message.type==='batchResume') {
    let {batch,publicationAttempt}=await chrome.storage.local.get(['batch','publicationAttempt']);
    if(!batch?.enabled) throw new Error('Нет приостановленной партии.');
    if(batch.captcha) {
      const reply=await chrome.tabs.sendMessage(batch.captchaTabId||batch.tabId,{type:'captchaResume',batchId:batch.id});
      if(!reply?.ok) throw new Error(reply?.error || 'Вкладка с CAPTCHA недоступна.');
    } else {
      if(!batch.needsFix) throw new Error('Партия уже выполняется.');
      if((publicationAttempt?.status==='published' || (publicationAttempt?.status==='unconfirmed' && !batch.unconfirmed)) && publicationAttempt.batchId===batch.id &&
          publicationAttempt.scheduledAt>(batch.lastDate||0)) {
        batch={...batch,completed:batch.completed+1,lastDate:publicationAttempt.scheduledAt,
          uncertainDates:[...(batch.uncertainDates||[]),...(publicationAttempt.status==='unconfirmed'?[publicationAttempt.scheduledAt]:[])]};
        if(batch.completed>=batch.amount) {
          await chrome.storage.local.set({batch:{...batch,enabled:false,running:false,needsFix:false,done:true,error:''}});
          return chrome.storage.local.get('batch');
        }
      }
      if(publicationAttempt?.status==='pending') {
        if(message.confirmNoPost!==true) throw new Error('Проверьте «Отложенные»: предыдущая запись могла быть сохранена.');
        await chrome.storage.local.remove('publicationAttempt');
      }
      await chrome.storage.local.set({batch:{...batch,running:true,needsFix:false,error:''}});
      batchLaunch(batch.id);
    }
    return chrome.storage.local.get('batch');
  }
  if(message.type==='batchStop') {
    return batchSerial(async()=>{
      const {batch}=await chrome.storage.local.get('batch');
      if(batch?.tabId) { try {await chrome.tabs.sendMessage(batch.tabId,{type:'batchStop',batchId:batch.id});}catch{} }
      if(batch?.inspectionTabId) {try {await chrome.tabs.sendMessage(batch.inspectionTabId,{type:'batchStop',batchId:batch.id});}catch{}}
      await chrome.storage.local.set({batch:{...batch,enabled:false,running:false,captcha:false,stopped:true,awaitingApproval:false}});
      return chrome.storage.local.get('batch');
    });
  }
  return batchSerial(async()=>{
    const {batch,activeJob}=await chrome.storage.local.get(['batch','activeJob']);
    const inspection=sender.tab?.id===batch?.inspectionTabId && ['batchCaptcha','batchHeartbeat'].includes(message.type);
    if(!batch?.enabled||batch.id!==message.batchId||(!inspection && batch.tabId!==sender.tab?.id)) throw new Error('Устаревший сеанс партии.');
    if(message.type==='batchHeartbeat') {
      if(activeJob?.tabId===batch.tabId) await chrome.storage.local.set({activeJob:{...activeJob,expires:Date.now()+15*60000}});
      return {};
    }
    if(message.type==='batchCaptcha') {
      await chrome.storage.local.set({batch:{...batch,captcha:message.paused===true,captchaTabId:message.paused?sender.tab.id:null,error:message.paused?'Решите CAPTCHA во вкладке VK и нажмите «ОК — продолжить».':''}});
      if(message.paused) {await chrome.tabs.update(sender.tab.id,{active:true});await batchNotify('Решите CAPTCHA во вкладке VK и нажмите «ОК — продолжить».');}
      else await chrome.action.setBadgeText({text:''});
      return {};
    }
    if(message.type==='batchProgress') {
      if(message.completed!==batch.completed+1||message.completed>batch.amount||!Number.isFinite(message.lastDate)||message.lastDate<=(batch.lastDate||0)) throw new Error('Неверная контрольная точка партии.');
      const done=message.completed===batch.amount;
      const uncertainDates=[...(batch.uncertainDates||[]),...(message.unconfirmed===true?[message.lastDate]:[])];
      await chrome.storage.local.set({batch:{...batch,completed:message.completed,lastDate:message.lastDate,
        enabled:!done,running:!done,done,captcha:false,error:'',needsFix:false,waitBeforeNext:false,uncertainDates}});
      await chrome.action.setBadgeText({text:''});return {};
    }
    if(message.type==='batchError') {
      if(await finishUnconfirmedBatch(true)) {await batchNotify(UNCONFIRMED_WARNING);return {};}
      await chrome.storage.local.set({batch:{...batch,running:false,needsFix:true,captcha:false,error:String(message.error)}});
      await batchNotify(String(message.error));return {};
    }
    throw new Error('Неизвестная команда партии.');
  });
}
async function batchInterrupted(expectedId,departedDocumentId) {
  return batchSerial(async()=>{
    const {batch}=await chrome.storage.local.get('batch');
    if(expectedId && batch?.id!==expectedId)return;
    if(departedDocumentId && batch?.documentId!==departedDocumentId)return;
    if(batch?.enabled && batch.running) {
      await chrome.storage.local.set({batch:{...batch,running:false,captcha:false,needsFix:true,
        error:'Вкладка или браузер были закрыты. Проверьте «Отложенные» перед продолжением партии.'}});
      await chrome.storage.local.remove(['activeJob']);
      if(typeof downloadDiagnostics==='function')await downloadDiagnostics('Вкладка или браузер были закрыты. Проверьте «Отложенные» перед продолжением партии.',batch.id);
    }
  });
}
async function batchCommitted(details) {
  if(details.frameId!==0)return;
  const {batch}=await chrome.storage.local.get('batch');
  if(batch?.enabled && batch.tabId===details.tabId && batch.documentId && details.documentId!==batch.documentId)
    await batchInterrupted(batch.id,batch.documentId);
}
chrome.runtime.onStartup.addListener(()=>batchInterrupted().catch(console.error));
chrome.runtime.onInstalled.addListener(async()=>{
  await chrome.alarms.clear('tri-sloga-publish');await chrome.alarms.clear('tri-sloga-watchdog');
  await chrome.storage.local.set({schedule:{enabled:false}});await batchInterrupted();
});
chrome.tabs.onRemoved?.addListener(tabId=>{
  chrome.storage.local.get('batch').then(({batch})=>{if(batch?.tabId===tabId)return batchInterrupted(batch.id);}).catch(console.error);
});
// VK changes history and loading status without replacing its document.
// Only a committed new main-frame document interrupts a live batch.
chrome.webNavigation?.onCommitted?.addListener(details=>batchCommitted(details).catch(console.error));
chrome.notifications.onClicked.addListener(id=>{
  if(id==='tri-sloga-error')chrome.storage.local.get('batch').then(({batch})=>batch?.captchaTabId?
    chrome.tabs.update(batch.captchaTabId,{active:true}):batchTab()).catch(console.error);
});
