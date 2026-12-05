"""VK photo chooser without production test IDs; all browser fixtures are offline."""
import unittest
import test_extension

class SemanticPhotoTests(unittest.TestCase):
    setUpClass=classmethod(test_extension.ExtensionTests.setUpClass.__func__)
    tearDownClass=classmethod(test_extension.ExtensionTests.tearDownClass.__func__)
    setUp=test_extension.ExtensionTests.setUp
    tearDown=test_extension.ExtensionTests.tearDown
    content=test_extension.ExtensionTests.content
    native_photo_fixture=test_extension.ExtensionTests.native_photo_fixture

    def test_select_from_vk_and_photo_vk_are_clicked_without_testids(self):
        self.native_photo_fixture("editor.insertAdjacentHTML('beforeend','<div class=page_preview_photo data-photo-id=-220995299_1>Photo</div>')")
        self.page.evaluate("()=>{document.querySelectorAll('[data-testid]').forEach(el=>el.removeAttribute('data-testid'))}")
        self.page.evaluate('TriSloga.attachPhoto()')
        self.assertTrue(self.page.evaluate('TriSloga.state.photoAttached'))
        self.assertTrue(self.page.locator('#photoPicker').is_hidden())

    def grid_fixture(self):
        self.native_photo_fixture('')
        self.page.evaluate('''()=>{
          document.querySelectorAll('[data-testid]').forEach(el=>el.removeAttribute('data-testid'));
          TriSloga.state.communityContext=true;
          photoPicker.innerHTML=`<h2>Прикрепление фотографии</h2><button>К моим фото</button>
            <button id=album><img width=90 height=90>Альбом</button><h3>Все фотографии</h3>
            <button id=card role=checkbox aria-checked=false><img width=90 height=90></button>
            <button id=done disabled>Выбрать фотографии</button>`;
          album.onclick=()=>{throw Error('Must not open album')};
          card.onclick=()=>{card.setAttribute('aria-checked','true');done.disabled=false;};
          done.onclick=()=>{
            if(card.getAttribute('aria-checked')!=='true')throw Error('No selected photo');
            editor.insertAdjacentHTML('beforeend','<div><img width=120 height=120><button aria-label="Удалить фотографию">×</button></div>');
            photoPicker.hidden=true;
          };
        }''')

    def test_complete_idless_grid_and_attachment_verification_without_testids(self):
        self.grid_fixture()
        self.page.evaluate('TriSloga.attachPhoto()')
        self.assertTrue(self.page.evaluate('TriSloga.state.photoAttached'))
        self.assertTrue(self.page.evaluate('TriSloga.state.photo.nativeGrid'))
        self.assertEqual(self.page.evaluate('TriSloga.photoAttachments(TriSloga.currentComposerRoot()).length'),1)
        self.assertEqual(self.page.locator('#card').get_attribute('aria-checked'),'true')

    def test_personal_grid_and_album_tiles_are_not_community_photos(self):
        self.grid_fixture()
        self.page.evaluate('photoPicker.hidden=false')
        self.assertEqual(self.page.evaluate('TriSloga.nativePhotoCards(photoPicker).map(item=>item.card.id)'),['card'])
        self.page.evaluate("photoPicker.querySelector('button').textContent='К фото сообщества'")
        self.assertEqual(self.page.evaluate('TriSloga.nativePhotoCards(photoPicker).length'),0)

    def test_explicit_foreign_owner_is_rejected_in_semantic_grid(self):
        self.grid_fixture()
        self.page.evaluate("photoPicker.hidden=false;card.dataset.photoId='-999_1'")
        self.assertEqual(self.page.evaluate('TriSloga.nativePhotoCards(photoPicker).length'),0)

    def test_audio_cover_with_remove_button_is_not_an_extra_photo(self):
        self.grid_fixture()
        self.page.evaluate('TriSloga.attachPhoto()')
        self.page.evaluate('''editor.insertAdjacentHTML('beforeend','<div data-audio-id="-220995299_5"><img width=120 height=120><button>Удалить</button></div>')''')
        self.assertEqual(self.page.evaluate('TriSloga.photoAttachments(editor).length'),1)
