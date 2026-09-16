"""
Prompt Flow Node: 检索知识库语料 (Azure AI Search 或本地典范语料)
"""
import os
from typing import List, Dict

FALLBACK_PASSAGES = [
    {
        "title": "水调歌头·明月几时有",
        "author": "苏轼",
        "text": "明月几时有？把酒问青天。不知天上宫阙，今夕是何年。人有悲欢离合，月有阴晴圆缺，此事古难全。但愿人长久，千里共婵娟。"
    },
    {
        "title": "望月怀远",
        "author": "张九龄",
        "text": "海上生明月，天涯共此时。情人怨遥夜，竟夕起相思。灭烛怜光满，披衣觉露滋。不堪盈手赠，还寝梦佳期。"
    }
]

def retrieve(query: str, enable_rag: bool = True) -> List[Dict[str, str]]:
    if not enable_rag:
        return []
    
    endpoint = os.environ.get("AZURE_SEARCH_ENDPOINT")
    api_key = os.environ.get("AZURE_SEARCH_API_KEY")
    
    if endpoint and api_key:
        try:
            from azure.core.credentials import AzureKeyCredential
            from azure.search.documents import SearchClient
            from openai import AzureOpenAI
            
            ai_client = AzureOpenAI(
                azure_endpoint=os.environ["AZURE_OPENAI_ENDPOINT"],
                api_key=os.environ["AZURE_OPENAI_API_KEY"],
                api_version="2024-12-01-preview"
            )
            emb = ai_client.embeddings.create(
                model=os.environ.get("AZURE_EMBEDDING_DEPLOYMENT", "text-embedding-3-small"),
                input=[query]
            ).data[0].embedding
            
            client = SearchClient(endpoint, os.environ.get("AZURE_SEARCH_INDEX_NAME", "poetry-corpus"), AzureKeyCredential(api_key))
            res = client.search(
                search_text="*",
                vector_queries=[{"kind": "vector", "vector": emb, "k_nearest_neighbors": 2, "fields": "embedding"}],
                select=["text", "title", "author"],
                top=2
            )
            docs = [{"title": d.get("title", ""), "author": d.get("author", ""), "text": d.get("text", "")} for d in res]
            if docs:
                return docs
        except Exception:
            pass
            
    return FALLBACK_PASSAGES
