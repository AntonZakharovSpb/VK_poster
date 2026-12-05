"""Offline final-screen checks after VK changes the attachment markup."""
import unittest
import test_extension
import test_photo_semantics
import test_batch

class FinalScreenTests(unittest.TestCase):
    setUpClass=classmethod(test_extension.ExtensionTests.setUpClass.__func__)
    tearDownClass=classmethod(test_extension.ExtensionTests.tearDownClass.__func__)
    setUp=test_extension.ExtensionTests.setUp
    tearDown=test_extension.ExtensionTests.tearDown
    content=test_extension.ExtensionTests.content
    native_photo_fixture=test_extension.ExtensionTests.native_photo_fixture
    grid_fixture=test_photo_semantics.SemanticPhotoTests.grid_fixture
    calendar_fixture=test_batch.BatchPageTests.calendar_fixture

    def attached_photo(self):
        self.grid_fixture()
        self.page.evaluate('''()=>{
          const done=document.getElementById('done'),original=done.onclick;
          done.onclick=()=>{original();editor.querySelector('img').src='https://sun1.vkuserphoto.ru/selected-photo.jpg?size=200';};
        }''')
        self.page.evaluate('TriSloga.attachPhoto()')

    def test_final_edit_only_preview_matches_previously_selected_photo(self):
        self.attached_photo()
        self.page.evaluate('''editor.innerHTML='<div role=button aria-label="Редактировать"><img src="https://sun1.vkuserphoto.ru/selected-photo.jpg?size=800" width=200 height=200></div><button>Запланировать</button>' ''')
        self.assertEqual(self.page.evaluate('TriSloga.photoAttachments(editor).length'),1)

    def test_changed_or_missing_photo_does_not_pass_final_verification(self):
        self.attached_photo()
        self.page.evaluate('''editor.innerHTML='<div role=button aria-label="Редактировать"><img src="https://sun1.vkuserphoto.ru/other-photo.jpg" width=200 height=200></div>' ''')
        self.assertEqual(self.page.evaluate('TriSloga.photoAttachments(editor).length'),0)
        self.page.evaluate('editor.replaceChildren()')
        self.assertEqual(self.page.evaluate('TriSloga.photoAttachments(editor).length'),0)

    def test_audio_cover_is_excluded_and_duplicate_photo_is_detected(self):
        self.attached_photo()
        self.page.evaluate('''editor.innerHTML='<img src="https://sun1.vkuserphoto.ru/selected-photo.jpg?size=800" width=200 height=200><div data-azvk-audio=true><img src="https://sun1.vkuserphoto.ru/audio.jpg" width=100 height=100></div>' ''')
        self.assertEqual(self.page.evaluate('TriSloga.photoAttachments(editor).length'),1)
        self.page.evaluate("editor.append(editor.querySelector('img').cloneNode())")
        self.assertEqual(self.page.evaluate('TriSloga.photoAttachments(editor).length'),2)

    def test_author_uses_verified_community_entry_but_rejects_explicit_wrong_author(self):
        self.content('<div id=editor role=dialog><button>Пригласить соавторов</button><button>Запланировать</button></div>')
        self.page.evaluate('TriSloga.state.composer={modern:true};TriSloga.state.communityContext=true')
        self.assertTrue(self.page.evaluate('TriSloga.authorVerified(editor)'))
        self.page.evaluate('''editor.insertAdjacentHTML('afterbegin','<button aria-label="Автор публикации" data-owner-id="123">Личный профиль</button>')''')
        self.assertFalse(self.page.evaluate('TriSloga.authorVerified(editor)'))

    def test_calendar_and_queue_button_work_without_testids(self):
        self.calendar_fixture()
        self.page.evaluate("()=>{document.querySelectorAll('[data-testid]').forEach(el=>el.removeAttribute('data-testid'))}")
        self.assertEqual(self.page.evaluate("TriSloga.prepareScheduledSubmission(1791574740000).then(button=>button.textContent)"),'Добавить в очередь')
        self.assertIn('22:39',self.page.locator('#dateButton').inner_text())
        self.assertIsNone(self.page.evaluate('window.queueClicks'))

    def test_full_semantic_workflow_schedules_once_after_preview_changes(self):
        self.calendar_fixture()
        self.page.evaluate('''()=>{
          document.querySelectorAll('[data-testid]').forEach(el=>el.removeAttribute('data-testid'));
          editor.hidden=true;editor.querySelector('[contenteditable]').id='message';
          const queue=editor.querySelector('button:last-child');queue.id='queue';queue.textContent='Опубликовать';
          queue.onclick=()=>{if(queue.textContent!=='Добавить в очередь')throw Error('Must schedule');window.queued=(window.queued||0)+1;editor.hidden=true;};
          dateButton.hidden=true;dateButton.textContent='Запланировать';
          dateButton.onclick=()=>{
            calendar.hidden=!calendar.hidden;
            if(!calendar.hidden){queue.textContent='Добавить в очередь';if(!selectedDate)dateButton.textContent='Сегодня в 23:39';renderCalendar();}
          };
          editor.insertAdjacentHTML('beforeend',`<button id=fromVK onclick="photoMenu.hidden=false">Выбрать из ВКонтакте</button>
            <button id=next>Далее</button><button id=music hidden onclick="audioPicker.hidden=false">Музыка</button>`);
          document.body.insertAdjacentHTML('afterbegin','<h1>Три Слога</h1><a href=/wall-220995299>Стена</a><button onclick="editor.hidden=false">Создать</button>');
          document.body.insertAdjacentHTML('beforeend',`<div id=photoMenu role=dialog hidden><button onclick="photoMenu.hidden=true;photoPicker.hidden=false">Фото VK</button></div>
            <div id=photoPicker role=dialog hidden><h2>Прикрепление фотографии</h2><button>К моим фото</button><h3>Все фотографии</h3>
            <label><img width=90 height=90><input type=checkbox></label><button id=photoDone>Выбрать фотографии</button></div>
            <div id=audioPicker role=dialog hidden><span role=button>К моей музыке</span><input placeholder="Поиск музыки">
              <div role=button><span>Song</span><span>Три слога</span><span>3:24</span><input type=checkbox></div><button id=audioDone>Прикрепить</button></div>`);
          photoDone.onclick=()=>{
            if(!photoPicker.querySelector('input').checked)throw Error('No selected photo');
            editor.insertAdjacentHTML('beforeend','<div id=photoPreview><img src="https://sun1.vkuserphoto.ru/selected.jpg?size=200" width=200 height=200><button aria-label="Удалить фотографию">×</button></div>');photoPicker.hidden=true;
          };
          next.onclick=()=>{
            photoPreview.querySelector('button').remove();photoPreview.setAttribute('role','button');photoPreview.setAttribute('aria-label','Редактировать');
            photoPreview.querySelector('img').src='https://sun1.vkuserphoto.ru/selected.jpg?size=800';
            message.hidden=true;next.hidden=true;fromVK.hidden=true;music.hidden=false;dateButton.hidden=false;
          };
          audioDone.onclick=()=>{
            if(!audioPicker.querySelector('input[type=checkbox]').checked)throw Error('No selected audio');
            editor.insertAdjacentHTML('beforeend','<div><span>Song</span><span>Три слога</span><button aria-label="Удалить аудиозапись">×</button></div>');audioPicker.hidden=true;
          };
          window.sent=[];
          chrome.runtime.sendMessage=async msg=>{
            sent.push(msg);if(msg.type==='claim')return {ok:true,jobId:'fixture'};
            if(msg.type==='lyrics')return {ok:true,html:'<h1>Song</h1><p>Текст песни.</p>'};return {ok:true};
          };
        }''')
        result=self.page.evaluate('TriSloga.run({automatic:true,scheduledAt:1791574740000})')
        self.assertTrue(result['success'],result)
        self.assertEqual(self.page.evaluate('queued'),1)
        self.assertEqual(self.page.evaluate('sent.filter(msg=>msg.type==="beginPublish").length'),1)
        self.assertEqual(self.page.evaluate('TriSloga.state.attachmentCheck'),{'photos':1,'audio':1,'audioRequired':True})
