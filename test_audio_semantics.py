"""Offline music chooser regressions for VK markup without data-testid."""
import unittest
import test_extension

class SemanticAudioTests(unittest.TestCase):
    setUpClass=classmethod(test_extension.ExtensionTests.setUpClass.__func__)
    tearDownClass=classmethod(test_extension.ExtensionTests.tearDownClass.__func__)
    setUp=test_extension.ExtensionTests.setUp
    tearDown=test_extension.ExtensionTests.tearDown
    content=test_extension.ExtensionTests.content

    def fixture(self,title='',artist='Три слога',title_results=None,artist_results=None,community=None):
        self.content('''<div id=editor role=dialog><div contenteditable=true></div><button onclick="picker.hidden=false">Музыка</button></div>
          <div id=picker role=dialog hidden><span role=button>К моей музыке</span><input placeholder="Поиск музыки">
          <div id=rows></div><button id=done>Прикрепить</button></div>''')
        self.page.evaluate('''options=>{
          TriSloga.configure({...fixtureSettings,artist:options.artist},{owner:'-220995299',path:'/tri_sloga_band',name:'Три Слога',origin:'https://vk.ru'});
          TriSloga.state.composer={root:editor,editor:editor.querySelector('[contenteditable]'),modern:true};
          TriSloga.state.communityContext=true;TriSloga.state.songTitle=options.title;
          window.queries=[];window.messages=[];Math.random=()=>0;
          chrome.runtime.sendMessage=async msg=>{messages.push(msg);return {ok:true};};
          const render=list=>{
            rows.replaceChildren();
            for(const [artist,title] of list){
              const row=document.createElement('div');row.setAttribute('role','button');
              const heading=document.createElement('span');heading.textContent=title;
              const authors=document.createElement('span');
              for(const [index,name] of artist.split(',').entries()){
                if(index)authors.append(', ');
                const link=document.createElement('a');link.href='/artist/name'+index;link.textContent=name.trim();authors.append(link);
              }
              const duration=document.createElement('span');duration.textContent='3:24';
              const check=document.createElement('input');check.type='checkbox';
              row.append(heading,authors,duration,check);rows.append(row);
            }
          };
          render(options.community);
          picker.querySelector('input').oninput=e=>{
            queries.push(e.target.value);
            render(!e.target.value?options.community:e.target.value===options.artist?options.artistResults:options.titleResults);
          };
          done.onclick=()=>{
            const selected=rows.querySelectorAll('input:checked');if(selected.length!==1)throw Error('Select one track');
            const row=selected[0].parentElement,summary=document.createElement('div');
            for(const span of [...row.children].filter(el=>el.tagName==='SPAN'))summary.append(span.cloneNode(true));
            const remove=document.createElement('button');remove.setAttribute('aria-label','Удалить аудиозапись');remove.textContent='×';summary.append(remove);
            editor.append(summary);picker.hidden=true;
          };
        }''',{'title':title,'artist':artist,'titleResults':title_results or [],'artistResults':artist_results or [],'community':community or []})

    def test_fourth_result_with_coauthors_is_chosen_by_title(self):
        self.fixture('На связи',title_results=[['Другой','На связи'],['Три слога','Другая'],['Чужой','Связь'],['Соавтор, Три слога, Ещё автор','На связи']])
        self.page.evaluate('TriSloga.attachAudio()')
        self.assertEqual(self.page.evaluate('queries'),['Три слога На связи'])
        self.assertEqual(self.page.evaluate('TriSloga.state.audio.title'),'На связи')
        self.assertEqual(self.page.evaluate('TriSloga.state.audio.artist'),'Соавтор, Три слога, Ещё автор')
        self.assertEqual(self.page.evaluate('TriSloga.audioAttachments(editor).length'),1)

    def test_artist_only_mixed_results_reject_similar_foreign_names(self):
        self.fixture(artist_results=[['Найк Борзов','Три слова'],['TRI SLOVA','Мой путь'],['Три слога','Бродский'],['INSTASAMKA','ТРИ СЛОВА']])
        self.page.evaluate('TriSloga.attachAudio()')
        self.assertEqual(self.page.evaluate('TriSloga.state.audio.title'),'Бродский')
        self.assertEqual(self.page.evaluate('messages.filter(msg=>msg.type==="artistWarning").length'),0)

    def test_no_artist_warns_and_uses_cached_community_tracks(self):
        self.fixture(artist='Опечатка',artist_results=[['Чужой','Глобальный результат']],community=[['Любой артист','Из сообщества']])
        self.page.evaluate('TriSloga.attachAudio()')
        self.assertEqual(self.page.evaluate('queries'),['Опечатка',''])
        self.assertEqual(self.page.evaluate('TriSloga.state.audio.title'),'Из сообщества')
        self.assertEqual(self.page.evaluate('messages.filter(msg=>msg.type==="artistWarning").length'),1)

    def test_absent_title_uses_random_matching_artist_not_global_first(self):
        self.fixture('Не найдена',title_results=[['Три слога','Другое название']],artist_results=[['Чужой','Посторонняя'],['Гость, Три слога','Нужный исполнитель']])
        self.page.evaluate('TriSloga.attachAudio()')
        self.assertEqual(self.page.evaluate('queries'),['Три слога Не найдена','Три слога'])
        self.assertEqual(self.page.evaluate('TriSloga.state.audio.title'),'Нужный исполнитель')

    def test_community_track_artist_link_is_not_clicked_as_owner_switch(self):
        self.fixture(artist_results=[['Три слога','Песня']],community=[['Три слога','Резерв']])
        self.page.evaluate('TriSloga.attachAudio()')
        self.assertEqual(self.page.url,'https://vk.ru/tri_sloga_band')
        self.assertEqual(self.page.evaluate('TriSloga.state.audio.title'),'Песня')

    def test_first_query_preserves_title_already_containing_artist(self):
        title='тРи СлОгА — Звезда моих тревожных'
        self.fixture(title,title_results=[['Три слога','Звезда моих тревожных']])
        self.page.evaluate('TriSloga.attachAudio()')
        self.assertEqual(self.page.evaluate('queries'),[title])

    def test_artist_in_title_does_not_change_artist_only_fallback(self):
        title='Три слога — Не найдена'
        self.fixture(title,title_results=[],artist_results=[['Три слога','Резервная песня']])
        self.page.evaluate('TriSloga.attachAudio()')
        self.assertEqual(self.page.evaluate('queries'),[title,'Три слога'])
        self.assertEqual(self.page.evaluate('TriSloga.state.audio.title'),'Резервная песня')

    def test_similar_word_is_not_mistaken_for_artist_name(self):
        self.fixture('Три слогана',title_results=[['Три слога','Три слогана']])
        self.page.evaluate('TriSloga.attachAudio()')
        self.assertEqual(self.page.evaluate('queries'),['Три слога Три слогана'])

    def test_artist_prefix_does_not_hide_short_song_titles(self):
        cases=[('три слога - много зла','Много зла'),('три слога - заснежье','Заснежье'),
               ('ТРИ СЛОГА — На связи','На связи')]
        for index,(title,track) in enumerate(cases):
            with self.subTest(title=title):
                # A fresh page prevents a prior attachment affecting the next run.
                if index:
                    self.tearDown()
                    self.setUp()
                self.fixture(title,title_results=[['Три слога',track]],artist_results=[['Три слога','Случайная песня']])
                self.page.evaluate('TriSloga.attachAudio()')
                self.assertEqual(self.page.evaluate('queries'),[title])
                self.assertEqual(self.page.evaluate('TriSloga.state.audio.title'),track)

    def test_artist_suffix_and_collaborations_match_but_foreign_credit_is_rejected(self):
        title='Заснежье — Три слога'
        self.fixture(title,title_results=[['Другой артист','Заснежье'],['Гость, Три слога','Заснежье']])
        self.page.evaluate('TriSloga.attachAudio()')
        self.assertEqual(self.page.evaluate('queries'),[title])
        self.assertEqual(self.page.evaluate('TriSloga.state.audio.artist'),'Гость, Три слога')
