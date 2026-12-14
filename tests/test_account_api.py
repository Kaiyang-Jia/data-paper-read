"""New web accounts: isolated storage, revocation, migration and concurrency."""
from concurrent.futures import ThreadPoolExecutor
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import app as server
from get_data import local_user_db as db
from research.account_store import AccountStore, NoteConflict

PAPER = {'doi': '10.1234/account-test', 'title': 'Account test paper', 'titleCn': '账户验收文献'}
KEY = 'doi:10.1234/account-test'
PASSWORD = 'test-password-only'


class AccountAPITest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.database = patch.object(db, 'DATABASE_PATH', str(Path(self.temp.name) / 'users.db'))
        self.backend = patch.object(server, 'USER_DB', db.LocalUserDB)
        self.database.start()
        self.backend.start()
        db.LocalUserDB.initialize_tables()
        self.client = server.app.test_client()
        self.headers = {}

    def tearDown(self):
        self.backend.stop()
        self.database.stop()
        self.temp.cleanup()

    def start(self, client=None, email='first@example.invalid', register=True):
        client = client or self.client
        csrf = client.get('/api/account/session').get_json()['csrfToken']
        result = client.post('/api/account/' + ('register' if register else 'login'),
            json={'email': email, 'password': PASSWORD, 'confirmPassword': PASSWORD, 'displayName': '测试账号'},
            headers={'X-CSRF-Token': csrf})
        self.assertEqual(result.status_code, 200, result.get_json())
        data = result.get_json()
        headers = {'X-CSRF-Token': data['csrfToken'], 'X-Account-User': str(data['user']['id'])}
        if client is self.client:
            self.headers = headers
        return headers

    def post(self, path, data):
        return self.client.post('/api/account/' + path, json=data, headers=self.headers)

    def library(self, client=None, headers=None):
        result = (client or self.client).get('/api/account/library', headers=headers or self.headers)
        self.assertEqual(result.status_code, 200, result.get_json())
        return result.get_json()

    def test_persistence_isolation_profile_and_history(self):
        self.start()
        self.assertEqual(self.post('profile', {'displayName': '更新昵称', 'researchField': ''}).status_code, 200)
        self.assertEqual(self.post('favorite', {'article': PAPER, 'favorite': True, 'user_id': 999}).status_code, 200)
        self.assertEqual(self.post('note', {'article': PAPER, 'text': '私人笔记', 'revision': 0}).status_code, 200)
        self.assertEqual(self.post('read', {'article': PAPER}).status_code, 200)
        self.assertEqual(len(self.library()['history']), 1)
        other = server.app.test_client()
        other_headers = self.start(other, 'other@example.invalid')
        self.assertEqual(self.library(other, other_headers), {'favorites': [], 'notes': {}, 'history': []})
        mismatch = other.post('/api/account/note', json={'article': PAPER, 'text': 'attack', 'revision': 1},
            headers={**other_headers, 'X-Account-User': self.headers['X-Account-User']})
        self.assertEqual(mismatch.status_code, 409)
        self.assertEqual(self.post('logout', {}).status_code, 200)
        self.assertEqual(self.client.get('/api/account/library', headers=self.headers).status_code, 401)
        self.start(register=False)
        saved = self.library()
        self.assertEqual(len(saved['favorites']), 1)
        self.assertEqual(saved['notes'][KEY]['text'], '私人笔记')
        self.post('history/clear', {})
        self.assertEqual(self.library()['history'], [])
        self.assertEqual(len(self.library()['favorites']), 1)

    def test_project_round_trip_and_independent_screening_decisions(self):
        self.start()
        project = {'id': '5321c7e5-3e93-4704-b405-f8745054743b', 'revision': 0,
                   'name': '覆盖范围比较', 'question': '哪些数据覆盖中国绿洲？',
                   'requirements': {'domains': ['geospatial'], 'conditions': [
                       {'field': 'geospatial.region', 'priority': 'required', 'value': ['中国绿洲']}]},
                   'candidates': [{'article': PAPER, 'status': 'excluded', 'reason': '年份不足'}]}
        first = self.post('project/save', project)
        self.assertEqual(first.status_code, 200)
        saved = first.get_json()
        self.assertEqual(self.post('project/save', project).get_json(), saved)
        other = server.app.test_client()
        headers = self.start(other, 'other@example.invalid')
        self.assertEqual(other.get('/api/account/projects', headers=headers).get_json()['projects'], [])
        self.assertEqual(other.post('/api/account/project/open', json={'id': saved['id']}, headers=headers).status_code, 404)
        other_project = {**project, 'id': '53ba6471-fb14-4209-ab13-be41d78c760b', 'name': '另一课题',
                         'candidates': [{'article': PAPER, 'status': 'adopted', 'reason': '满足该课题要求'}]}
        self.assertEqual(self.post('project/save', other_project).status_code, 200)
        self.assertEqual(self.post('logout', {}).status_code, 200)
        self.start(register=False)
        self.assertEqual(self.post('project/open', {'id': saved['id']}).get_json(), saved)
        summary = self.client.get('/api/account/projects', headers=self.headers).get_json()['projects']
        self.assertEqual({s['name'] for s in summary}, {'覆盖范围比较', '另一课题'})
        self.assertTrue(all(s['count'] == 1 for s in summary))
        changed = self.post('project/save', {**saved, 'name': '更新后'}).get_json()
        self.assertEqual(changed['revision'], 2)
        stale = self.post('project/save', {**saved, 'name': '过期修改'})
        self.assertEqual((stale.status_code, stale.get_json()['code']), (409, 'project_conflict'))
        self.assertEqual(self.post('project/open', {'id': saved['id']}).get_json(), changed)
        for bad in ({'candidates': [project['candidates'][0]] * 2}, {'revision': True},
                    {'requirements': {'domains': ['unsupported']}}, {'candidates': [{'article': PAPER, 'status': 'bad'}]}):
            self.assertEqual(self.post('project/save', {**changed, **bad}).status_code, 400)

    def test_csrf_validation_and_no_private_caching(self):
        self.start()
        response = self.client.post('/api/account/favorite', json={'article': PAPER, 'favorite': True})
        self.assertEqual(response.status_code, 403)
        response = self.client.get('/api/account/library', headers=self.headers)
        self.assertIn('no-store', response.headers['Cache-Control'])
        self.assertEqual(self.post('favorite', {'article': PAPER, 'favorite': 'false'}).status_code, 400)
        self.assertEqual(self.post('note', {'article': PAPER, 'text': 'x', 'revision': True}).status_code, 400)
        self.assertEqual(self.post('profile', []).status_code, 400)

    def test_logout_revokes_replayed_cookie(self):
        self.start()
        cookie = self.client.get_cookie('session').value
        self.post('logout', {})
        replay = server.app.test_client()
        replay.set_cookie('session', cookie)
        self.assertIsNone(replay.get('/api/account/session').get_json()['user'])

    def test_password_change_revokes_all_devices_and_old_token(self):
        self.start()
        other = server.app.test_client()
        other_headers = self.start(other, register=False)
        token = server.issue_miniprogram_token(int(self.headers['X-Account-User']))
        self.assertEqual(self.post('password', {'currentPassword': PASSWORD, 'password': 'new-test-password',
                                             'confirmPassword': 'new-test-password'}).status_code, 200)
        self.assertIsNone(other.get('/api/account/session').get_json()['user'])
        self.assertEqual(other.get('/api/account/library', headers=other_headers).status_code, 401)
        with server.app.test_request_context(headers={'Authorization': 'Bearer ' + token}):
            self.assertIsNone(server.get_miniprogram_user())
        csrf = self.client.get('/api/account/session').get_json()['csrfToken']
        self.assertEqual(self.client.post('/api/account/login', json={'email': 'first@example.invalid', 'password': 'new-test-password'},
                                         headers={'X-CSRF-Token': csrf}).status_code, 200)

    def test_note_conflict_and_tombstone_do_not_lose_other_device_edits(self):
        self.start()
        self.post('note', {'article': PAPER, 'text': '设备一', 'revision': 0})
        conflict = self.post('note', {'article': PAPER, 'text': '设备二', 'revision': 0})
        self.assertEqual(conflict.status_code, 409)
        self.assertEqual(conflict.get_json()['note']['text'], '设备一')
        self.post('note', {'article': PAPER, 'text': '', 'revision': 1})
        self.assertEqual(self.post('note', {'article': PAPER, 'text': '旧内容', 'revision': 1}).status_code, 409)
        # Lost response retry is idempotent even after revision increment.
        self.assertEqual(self.post('note', {'article': PAPER, 'text': '', 'revision': 1}).status_code, 200)

    def test_import_merges_preserves_original_and_can_retry(self):
        self.start()
        self.post('note', {'article': PAPER, 'text': '账号版本', 'revision': 0})
        data = {'entries': [{'article': PAPER, 'favorite': True, 'note': '浏览器版本'}]}
        first = self.post('import', data).get_json()
        self.assertEqual(first['conflicts'], 1)
        second = self.post('import', data).get_json()
        self.assertTrue(second['alreadyImported'])
        saved = self.library()
        self.assertEqual(len(saved['favorites']), 1)
        self.assertEqual(saved['notes'][KEY]['text'].count('浏览器版本'), 1)
        self.assertIn('账号版本', saved['notes'][KEY]['text'])
        # Catalog corrections and local favorite changes do not duplicate notes.
        data['entries'][0]['article'] = {**PAPER, 'titleCn': '更新后的题名'}
        self.assertTrue(self.post('import', data).get_json()['alreadyImported'])
        data['entries'][0]['favorite'] = False
        self.assertEqual(self.post('import', data).status_code, 200)
        self.assertEqual(self.library()['notes'][KEY]['text'].count('浏览器版本'), 1)

    def test_oversized_import_rolls_back_without_changing_favorites(self):
        self.start()
        self.post('note', {'article': PAPER, 'text': 'a' * 19000, 'revision': 0})
        result = self.post('import', {'entries': [{'article': PAPER, 'favorite': True, 'note': 'b' * 2000}]})
        self.assertEqual(result.status_code, 400)
        self.assertEqual(self.library()['favorites'], [])
        self.assertEqual(self.library()['notes'][KEY]['text'], 'a' * 19000)

    def test_legacy_login_cannot_bypass_rate_or_origin_protection(self):
        self.start()
        self.assertEqual(self.client.post('/login', data={'email': 'first@example.invalid', 'password': PASSWORD},
            headers={'Origin': 'https://untrusted.example'}).status_code, 403)
        accounts = AccountStore(db.LocalUserDB)
        for _ in range(10):
            accounts.permit_attempt('email:first@example.invalid')
        self.assertEqual(self.client.post('/login', data={'email': 'first@example.invalid', 'password': PASSWORD}).status_code, 429)

    def test_concurrent_note_creates_cannot_overwrite_each_other(self):
        self.start()
        store = AccountStore(db.LocalUserDB)
        paper = server.normalize_user_article(PAPER)
        def write(body):
            try:
                store.save_note(int(self.headers['X-Account-User']), paper, body, 0)
                return 'saved'
            except NoteConflict:
                return 'conflict'
        with ThreadPoolExecutor(max_workers=2) as pool:
            results = list(pool.map(write, ['one', 'two']))
        self.assertCountEqual(results, ['saved', 'conflict'])

    def test_rate_limit_and_legacy_user_compatibility(self):
        user_id = db.LocalUserDB.create_user('legacy@example.invalid', server.generate_password_hash(PASSWORD), '旧账号', '')
        db.LocalUserDB.toggle_favorite(user_id, server.normalize_user_article(PAPER), True)
        self.start(email='legacy@example.invalid', register=False)
        self.assertEqual(len(self.library()['favorites']), 1)
        for _ in range(10):
            response = self.post('login', {'email': 'legacy@example.invalid', 'password': 'wrong-password'})
        self.assertEqual(response.status_code, 429)

    def test_password_reset_flow_and_session_revocation(self):
        self.start()
        other = server.app.test_client()
        other_headers = self.start(other, register=False)
        csrf = self.client.get('/api/account/session').get_json()['csrfToken']
        # Without SMTP and without explicit dev flag, production refuses to leak reset codes
        disabled = self.client.post('/api/account/password/forgot',
            json={'email': 'first@example.invalid'},
            headers={'X-CSRF-Token': csrf})
        self.assertEqual(disabled.status_code, 503)

        with patch.dict(os.environ, {'DATAPAPER_ALLOW_DEV_RESET_CODE': 'true'}):
            forgot = self.client.post('/api/account/password/forgot',
                json={'email': 'first@example.invalid'},
                headers={'X-CSRF-Token': csrf})
        self.assertEqual(forgot.status_code, 200, forgot.get_json())
        dev_code = forgot.get_json().get('devCode')
        self.assertRegex(dev_code or '', r'^\d{6}$')

        wrong = self.client.post('/api/account/password/reset',
            json={'email': 'first@example.invalid', 'code': '000000' if dev_code != '000000' else '111111',
                  'password': 'reset-password-123', 'confirmPassword': 'reset-password-123'},
            headers={'X-CSRF-Token': csrf})
        self.assertEqual(wrong.status_code, 400)

        reset = self.client.post('/api/account/password/reset',
            json={'email': 'first@example.invalid', 'code': dev_code,
                  'password': 'reset-password-123', 'confirmPassword': 'reset-password-123'},
            headers={'X-CSRF-Token': csrf})
        self.assertEqual(reset.status_code, 200, reset.get_json())
        new_csrf = reset.get_json()['csrfToken']

        # Code cannot be reused
        reuse = self.client.post('/api/account/password/reset',
            json={'email': 'first@example.invalid', 'code': dev_code,
                  'password': 'another-password-123', 'confirmPassword': 'another-password-123'},
            headers={'X-CSRF-Token': new_csrf})
        self.assertEqual(reuse.status_code, 400)

        # Existing sessions on other devices are revoked
        self.assertIsNone(other.get('/api/account/session').get_json()['user'])
        self.assertEqual(other.get('/api/account/library', headers=other_headers).status_code, 401)

        # Can log in with the new password
        login_res = self.client.post('/api/account/login',
            json={'email': 'first@example.invalid', 'password': 'reset-password-123'},
            headers={'X-CSRF-Token': new_csrf})
        self.assertEqual(login_res.status_code, 200, login_res.get_json())

    def test_proxy_real_ip_isolates_distinct_clients_and_rejects_malformed_ip(self):
        self.start()
        csrf = self.client.get('/api/account/session').get_json()['csrfToken']
        # Exhaust forgot-password IP bucket (limit=20) for abusive IP 203.0.113.99
        for i in range(20):
            self.client.post('/api/account/password/forgot',
                json={'email': f'abuse{i}@example.invalid'},
                headers={'X-CSRF-Token': csrf, 'X-Real-IP': '203.0.113.99'})
        blocked = self.client.post('/api/account/password/forgot',
            json={'email': 'abuse99@example.invalid'},
            headers={'X-CSRF-Token': csrf, 'X-Real-IP': '203.0.113.99'})
        self.assertEqual(blocked.status_code, 429)

        # Normal user from a different real IP 198.51.100.8 is NOT locked out!
        with patch.dict(os.environ, {'DATAPAPER_ALLOW_DEV_RESET_CODE': 'true'}):
            allowed = self.client.post('/api/account/password/forgot',
                json={'email': 'first@example.invalid'},
                headers={'X-CSRF-Token': csrf, 'X-Real-IP': '198.51.100.8'})
        self.assertEqual(allowed.status_code, 200, allowed.get_json())

        # Malformed header falls back safely to remote_addr without crashing
        malformed = self.client.post('/api/account/password/forgot',
            json={'email': 'first@example.invalid'},
            headers={'X-CSRF-Token': csrf, 'X-Real-IP': 'not-an-ip; drop table'})
        self.assertIn(malformed.status_code, {200, 429, 503})


if __name__ == '__main__':
    unittest.main()
