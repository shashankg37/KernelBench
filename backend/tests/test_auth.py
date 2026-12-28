from dataclasses import replace
import time

from fastapi.testclient import TestClient
import jwt

from kernelbench.api import create_app
from kernelbench.config import Settings
from kernelbench.database import connect


def test_auth_lifecycle(database_url):
    settings = replace(Settings.from_env(), database_url=database_url,
                       auth_enabled=True, jwt_secret="test-secret-" * 4)
    with TestClient(create_app(settings)) as client:
        assert client.get("/overview").status_code == 401
        credentials = {"email": "Tester@example.com", "password": "correct-horse-battery"}
        registered = client.post("/auth/register", json=credentials)
        assert registered.status_code == 201
        assert registered.json()["user"]["email"] == "tester@example.com"
        assert "httponly" in registered.headers["set-cookie"].lower()
        token = client.cookies["kernelbench_session"]
        assert client.get("/overview").status_code == 200
        assert client.get("/auth/me").status_code == 200
        assert client.post("/auth/register", json=credentials).status_code == 409
        assert client.post("/auth/logout").status_code == 200
        assert client.get("/overview").status_code == 401
        assert client.get("/overview", headers={"Authorization": "Bearer " + token}).status_code == 401
        assert client.post("/auth/login", json={**credentials, "password": "wrong-password"}).status_code == 401
        assert client.post("/auth/login", json=credentials).status_code == 200
        claims = jwt.decode(client.cookies["kernelbench_session"], settings.jwt_secret,
                            algorithms=["HS256"], audience="kernelbench")
        claims["exp"] = int(time.time()) - 1
        expired = jwt.encode(claims, settings.jwt_secret, algorithm="HS256")
        assert client.get("/overview", headers={"Authorization": "Bearer " + expired}).status_code == 401
        assert client.post("/auth/logout", headers={"Origin": "https://elsewhere.example"}).status_code == 403


def test_google_login(database_url, monkeypatch):
    from google.oauth2 import id_token
    settings = replace(Settings.from_env(), database_url=database_url,
                       auth_enabled=True, google_client_id='test-client')
    with TestClient(create_app(settings)) as client:
        config = client.get('/auth/google/config').json()
        claims = {'sub': 'google-subject', 'email': 'google@example.com',
                  'email_verified': True, 'nonce': 'wrong'}
        def verify(token, transport, audience):
            assert audience == 'test-client'
            if token == 'invalid':
                raise ValueError('invalid')
            return claims
        monkeypatch.setattr(id_token, 'verify_oauth2_token', verify)
        assert client.post('/auth/google', json={'credential': 'invalid'}).status_code == 401
        assert client.post('/auth/google', json={'credential': 'valid'}).status_code == 401
        claims['nonce'] = config['nonce']
        result = client.post('/auth/google', json={'credential': 'valid'})
        assert result.status_code == 200
        assert client.get('/auth/me').json()['user']['email'] == 'google@example.com'
        assert client.post('/auth/google', json={'credential': 'valid'}).status_code == 401


def test_auth_attempt_limit(database_url):
    settings = replace(Settings.from_env(), database_url=database_url,
                       auth_enabled=True, jwt_secret="test-secret-" * 4)
    with TestClient(create_app(settings)) as client:
        assert client.get("/auth/google/config").status_code == 200
        with connect(settings.database_url) as db:
            db.cursor().executemany("INSERT INTO attempts VALUES (%s, %s)", [("testclient", int(time.time()))] * 30)
        assert client.post("/auth/login", json={
            "email": "tester@example.com", "password": "correct-horse-battery"
        }).status_code == 429


def test_workflow_identity_cannot_approve_or_impersonate_human_even_with_auth_disabled(database_url):
    settings = replace(Settings.from_env(), database_url=database_url, auth_enabled=False)
    app = create_app(settings)
    with TestClient(app) as client:
        # Approval remains authenticated even in local development mode.
        assert client.post('/runs/run-any/approval', json={'decision': 'reject'}).status_code == 401
        client.post('/auth/register', json={'email': 'human@example.com', 'password': 'correct-horse-battery'})
        response = client.post('/auth/workflow-token')
        assert response.status_code == 200
        token = response.json()['token']
        headers = {'Authorization': 'Bearer ' + token}
        # A valid human cookie cannot elevate an explicitly supplied service credential.
        assert client.post('/runs/run-any/approval', headers=headers, json={'decision': 'approve', 'reviewer': 'human@example.com'}).status_code == 403
        assert client.post('/auth/workflow-token', headers=headers).status_code == 403
        assert client.post('/auth/login', headers=headers, json={'email': 'human@example.com', 'password': 'correct-horse-battery'}).status_code == 403
        assert client.post('/copilot/plans', headers=headers, json={'message': 'Optimize'}).status_code == 403
        assert client.get('/playbook', headers=headers).status_code == 200
        scoped = {'Authorization': 'Bearer ' + app.state.issue_workflow_token('run-scoped')}
        assert client.get('/runs/run-other', headers=scoped).status_code == 403
        assert client.post('/runs', headers=scoped, json={}).status_code == 403
        assert client.get('/runs/run-scoped', headers=scoped).status_code == 404
