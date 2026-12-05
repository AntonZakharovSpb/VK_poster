"""Community startup regression coverage. No VK requests or publications."""
import unittest
from pathlib import Path
import test_extension
import test_batch

EXT=Path(__file__).parent/'extension'

class ReadinessPageTests(unittest.TestCase):
    setUpClass=classmethod(test_extension.ExtensionTests.setUpClass.__func__)
    tearDownClass=classmethod(test_extension.ExtensionTests.tearDownClass.__func__)
    setUp=test_extension.ExtensionTests.setUp
    tearDown=test_extension.ExtensionTests.tearDown
    workflow_fixture=test_extension.ExtensionTests.workflow_fixture
    content=test_extension.ExtensionTests.content

    def inspect(self,html):
        self.page.set_content(html)
        return self.page.evaluate("AZVK.inspectCommunityPage('https://vk.ru/tri_sloga_band')")

    def test_community_without_old_profile_marker_is_ready(self):
        result=self.inspect('<h1>Три Слога</h1><button data-testid=group_publish_create_button>Создать</button><a href=/wall-220995299>Стена</a>')
        self.assertEqual(result['status'],'ready')
        self.assertFalse(result['profile'])
        community=self.page.evaluate("AZVK.resolveCommunity('https://vk.ru/tri_sloga_band')")
        self.assertEqual(community['owner'],'-220995299')

    def test_december_community_without_any_testids_is_ready(self):
        result=self.inspect('<h1>Три Слога</h1><button>Вы подписаны</button><button>Создать</button><a href=/wall-220995299>Посты</a>')
        self.assertEqual(result['status'],'ready')
        self.assertTrue(result['publish'])
        self.assertEqual(self.page.evaluate("AZVK.resolveCommunity('https://vk.ru/tri_sloga_band').owner"),'-220995299')

    def test_permalink_owner_requires_matching_community_author_link(self):
        self.inspect('''<h1>Три Слога</h1><button>Создать</button>
          <section><a href=/tri_sloga_band>Три Слога</a><a href=/wall-220995299_200>5 декабря 2026</a></section>
          <section><a href=/other>Другой автор</a><a href=/wall-999_2>4 декабря 2026</a></section>''')
        self.assertEqual(self.page.evaluate("AZVK.resolveCommunity('https://vk.ru/tri_sloga_band').owner"),'-220995299')

    def test_multiple_create_buttons_do_not_bypass_identity_check(self):
        result=self.inspect('<h1>Три Слога</h1><button>Создать</button><button>Создать</button>')
        self.assertEqual(result['status'],'unrecognized')

    def test_login_and_captcha_are_distinct_from_network_timeout(self):
        self.assertEqual(self.inspect('<form id=login_form><input type=password></form>')['status'],'login')
        self.assertEqual(self.inspect('<iframe src=/captcha></iframe>')['status'],'captcha')

    def test_hidden_login_form_does_not_hide_ready_community(self):
        result=self.inspect('<form id=login_form hidden><input type=password></form><h1 data-testid=group-name>Три Слога</h1><section data-testid=group_publish_block>Создать</section>')
        self.assertEqual(result['status'],'ready')

    def test_unrecognized_page_is_not_claimed_to_be_ready(self):
        self.assertEqual(self.inspect('<h1>Три Слога</h1><p>Страница временно недоступна</p>')['status'],'unrecognized')
        self.page.evaluate("history.replaceState(null,'','/feed')")
        self.assertEqual(self.inspect('<h1>Новости</h1><section data-testid=feed-items>Лента</section>')['status'],'wrong-page')

    def test_mock_workflow_passes_login_without_old_profile_button(self):
        self.workflow_fixture()
        self.page.evaluate("document.querySelector('#top_profile_link').remove()")
        result=self.page.evaluate('TriSloga.run({automatic:true})')
        self.assertTrue(result['success'],result)
        self.assertEqual(self.page.evaluate('publishCount'),1)

    def test_create_and_dialog_detected_without_community_testids(self):
        self.workflow_fixture()
        self.page.evaluate('''()=>{
          for(const el of document.querySelectorAll('[data-testid]'))
            if(/^(group|posting_modal_box)/u.test(el.dataset.testid))el.removeAttribute('data-testid');
        }''')
        result=self.page.evaluate('TriSloga.openComposer({unattended:true}).then(c=>({modern:c.modern,context:TriSloga.state.communityContext}))')
        self.assertTrue(result['modern'])
        self.assertTrue(result['context'])

    def test_queue_dates_detected_without_post_testids(self):
        self.content('''<h2>Отложенные посты 1</h2><section><div>Три Слога</div><span>8 дек 2026 в 16:23</span><p>Текст</p><button>Опубликовать сейчас</button></section>''')
        self.page.evaluate("history.replaceState(null,'','/wall-220995299?postponed=1')")
        self.assertEqual(self.page.evaluate('TriSloga.scheduledPosts(document).length'),1)
        self.assertEqual(self.page.evaluate('TriSloga.latestPendingDate()'),1796736180000)

class ReadinessBackgroundTests(unittest.TestCase):
    setUpClass=classmethod(test_batch.BatchBackgroundTests.setUpClass.__func__)
    tearDownClass=classmethod(test_batch.BatchBackgroundTests.tearDownClass.__func__)
    setUp=test_batch.BatchBackgroundTests.setUp
    tearDown=test_batch.BatchBackgroundTests.tearDown
    start=test_batch.BatchBackgroundTests.start

    def prepare(self,status='ready',tab_status='loading'):
        self.page.evaluate('''({status,tabStatus})=>{
          store.batch={id:'readiness',enabled:true,running:true};
          chrome.tabs.get=async()=>({status:tabStatus});
          chrome.scripting.executeScript=async()=>[{result:{status,url:'https://vk.ru/tri_sloga_band',readyState:'interactive',profile:false}}];
        }''',{'status':status,'tabStatus':tab_status})

    def test_ready_dom_is_accepted_while_chrome_still_loading(self):
        self.prepare()
        result=self.page.evaluate("waitForCommunityPage({id:7},'readiness',fixtureSettings,{timeoutMs:100,pollMs:0})")
        self.assertEqual(result['status'],'ready')
        self.assertEqual(self.page.evaluate('store.batch.startupDiagnostic.tabStatus'),'loading')

    def test_unrecognized_dom_records_current_stage_and_reports_ui_error(self):
        self.prepare('unrecognized','complete')
        error=self.page.evaluate("async()=>{try{await waitForCommunityPage({id:7},'readiness',fixtureSettings,{timeoutMs:30,pollMs:0})}catch(e){return e.message}}")
        self.assertIn('интерфейс сообщества не распознан',error)
        self.assertEqual(self.page.evaluate('store.batch.startupDiagnostic.stage'),'community readiness')

    def test_injection_error_is_not_mislabeled_as_vpn(self):
        self.prepare()
        self.page.evaluate("()=>{chrome.scripting.executeScript=async()=>{throw Error('Cannot access contents of url')}}")
        error=self.page.evaluate("async()=>{try{await waitForCommunityPage({id:7},'readiness',fixtureSettings,{timeoutMs:30,pollMs:0})}catch(e){return e.message}}")
        self.assertIn('Cannot access',error)
        self.assertNotIn('VPN',error)

    def test_login_requests_action_immediately(self):
        self.prepare('login','complete')
        error=self.page.evaluate("async()=>{try{await waitForCommunityPage({id:7},'readiness',fixtureSettings,{timeoutMs:100,pollMs:0})}catch(e){return e.message}}")
        self.assertIn('войти в аккаунт',error)

    def test_existing_matching_tab_is_activated_without_reloading(self):
        self.start()
        self.assertFalse(self.page.evaluate("calls.some(c=>c.type==='create' && c.url==='https://vk.ru/tri_sloga_band')"))
        self.assertTrue(self.page.evaluate("calls.some(c=>c.type==='tab' && c.id===7 && c.active===true)"))

    def test_batch_start_proceeds_when_background_resources_never_finish(self):
        self.page.evaluate("()=>{chrome.tabs.get=async()=>({status:'loading'})}")
        self.start()
        self.assertTrue(self.page.evaluate("calls.some(c=>c.type==='inspectPending')"))
        self.assertTrue(self.page.evaluate("calls.some(c=>c.type==='batchStart')"))

    def test_diagnostics_excludes_previous_batch_page_snapshot(self):
        self.prepare()
        self.page.evaluate("waitForCommunityPage({id:7},'readiness',fixtureSettings,{timeoutMs:100,pollMs:0})")
        self.page.evaluate('''()=>{
          chrome.runtime.onMessage={addListener:()=>{}};
          chrome.downloads={download:async opts=>{window.download=opts;return 1;}};
          store.lastDiagnostic={batch:{id:'november-batch'},time:'2026-11-05',stage:'publish'};
        }''')
        self.page.add_script_tag(path=str(EXT/'background.js'))
        self.page.evaluate("downloadDiagnostics('Readiness failure','readiness')")
        data=self.page.evaluate("JSON.parse(decodeURIComponent(download.url.slice(download.url.indexOf(',')+1)))")
        self.assertIsNone(data['lastDiagnostic'])
        self.assertEqual(data['previousDiagnosticTime'],'2026-11-05')
        self.assertEqual(data['startupDiagnostic']['stage'],'community readiness')
