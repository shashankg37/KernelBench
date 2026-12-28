from fastapi.testclient import TestClient
from layer_B.real_agent import create_app

def test_real_agent_retrieval_version_isolation_and_patch(layer_b_database_url):
    app = create_app(layer_b_database_url, documents=[{'id':'a','text':'Returns accepted within 30 days.'}],
                     generate=lambda q, contexts, config: (contexts[0], 10))
    with TestClient(app) as client:
        original = {'system_prompt':'Use evidence','top_k':1,'filters':{}}
        request = {'question':'Returns policy','config':original,'config_version_id':'base','trace_id':'a'*32}
        result = client.post('/run',json=request)
        assert result.status_code == 200
        assert result.json()['retrieved_contexts'] == ['Returns accepted within 30 days.']
        changed = {**original,'system_prompt':'Ground all claims'}
        assert client.post('/run',json={**request,'config':changed}).status_code == 409
        patch = {'strategy':{'change_scope':'configuration','proposed_config':changed},'base_version':'base',
                 'candidate_version':'candidate','config':original,'activate':False}
        assert client.post('/patch',json=patch).json()['activated'] is False
        assert client.post('/run',json={**request,'config_version_id':'candidate','config':changed}).status_code == 200
        assert client.post('/run',json=request).status_code == 200
        assert client.post('/patch',json={**patch,'activate':True}).status_code == 422
