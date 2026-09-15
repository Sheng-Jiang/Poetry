#!/usr/bin/env python3
"""
三层检索对比脚本 —— Demo 4 核心道具。

终端输出每层（AI Search / Cosmos DB / pgvector / Redis）的：
  - 命中/未命中
  - 响应时间
  - 带 vs 不带元数据过滤的对比

Demo 4 「带元数据过滤的查询」的全部内容就是在终端跑这个脚本，
现场看两种路径的差异。

用法：
  python three_tier_query.py "春风得意马蹄疾" --author 李白
  python three_tier_query.py "春风得意马蹄疾"  # 不过滤
  python three_tier_query.py "春风得意马蹄疾" --author 白居易 --compare  # 对比两种过滤

环境变量（各层独立，缺哪个跳过哪个）：
  AZURE_OPENAI_ENDPOINT, AZURE_OPENAI_API_KEY, AZURE_EMBEDDING_DEPLOYMENT
  AZURE_SEARCH_ENDPOINT, AZURE_SEARCH_API_KEY, AZURE_SEARCH_INDEX_NAME
  AZURE_COSMOS_ENDPOINT, AZURE_COSMOS_KEY, AZURE_COSMOS_DATABASE, AZURE_COSMOS_CONTAINER
  PGHOST, PGUSER, PGPASSWORD, PGDATABASE
  REDIS_HOST, REDIS_PORT, REDIS_PASSWORD
"""

import argparse
import json
import os
import struct
import sys
import time
from typing import Optional

from openai import AzureOpenAI

# ─── 颜色输出 ────────────────────────────────────────────────────

GREEN = "\033[92m"
RED = "\033[91m"
YELLOW = "\033[93m"
CYAN = "\033[96m"
BOLD = "\033[1m"
RESET = "\033[0m"

EMBED_DIM = 1536
TOP_K = 5


def embed_query(text: str) -> list[float]:
    """用 Azure OpenAI 生成查询向量。"""
    client = AzureOpenAI(
        azure_endpoint=os.environ["AZURE_OPENAI_ENDPOINT"],
        api_key=os.environ["AZURE_OPENAI_API_KEY"],
        api_version="2024-12-01-preview",
    )
    deployment = os.environ.get("AZURE_EMBEDDING_DEPLOYMENT", "text-embedding-3-small")
    resp = client.embeddings.create(model=deployment, input=[text])
    return resp.data[0].embedding


def print_results(label: str, results: list[dict], elapsed_ms: float, author: Optional[str]):
    """格式化输出检索结果。"""
    hit = len(results) > 0
    status = f"{GREEN}命中 {len(results)} 条{RESET}" if hit else f"{RED}未命中{RESET}"
    print(f"\n  {BOLD}{label}{RESET}")
    print(f"  状态: {status}  |  耗时: {CYAN}{elapsed_ms:.1f}ms{RESET}")
    if author:
        print(f"  过滤: author = {author}")
    for i, r in enumerate(results[:TOP_K]):
        author_str = r.get("author", "?")
        title_str = r.get("title", "?")
        text_str = r.get("text", "?")[:60]
        score = r.get("score", r.get("distance", "?"))
        print(f"    {i+1}. [{author_str}] {title_str}: {text_str}  (score={score})")
    if not results:
        print(f"    {RED}（无结果）{RESET}")


# ─── AI Search ───────────────────────────────────────────────────

def query_ai_search(vector: list[float], author: Optional[str], pre_filter: bool) -> tuple[list[dict], float]:
    """查询 Azure AI Search。pre_filter=True 用 filter 参数，False 用后置过滤。"""
    from azure.core.credentials import AzureKeyCredential
    from azure.search.documents import SearchClient

    endpoint = os.environ.get("AZURE_SEARCH_ENDPOINT")
    api_key = os.environ.get("AZURE_SEARCH_API_KEY")
    index_name = os.environ.get("AZURE_SEARCH_INDEX_NAME", "poetry-corpus")
    if not endpoint or not api_key:
        return [], 0

    client = SearchClient(endpoint, index_name, AzureKeyCredential(api_key))

    recall_size = TOP_K * 5 if (author and not pre_filter) else TOP_K
    filter_str = f"author eq '{author}'" if (author and pre_filter) else None

    start = time.perf_counter()
    search_results = client.search(
        "*",
        vector_queries=[{
            "kind": "vector",
            "vector": vector,
            "k_nearest_neighbors": recall_size,
            "fields": "embedding",
        }],
        filter=filter_str,
        select=["text", "title", "author", "dynasty", "source"],
        top=recall_size,
    )

    results = []
    for r in search_results:
        doc = r
        if author and not pre_filter and doc.get("author") != author:
            continue
        results.append({
            "text": doc.get("text", ""),
            "title": doc.get("title", ""),
            "author": doc.get("author", ""),
            "dynasty": doc.get("dynasty", ""),
            "score": r.get("@search.score"),
        })
        if len(results) >= TOP_K:
            break

    elapsed = (time.perf_counter() - start) * 1000
    return results, elapsed


# ─── Cosmos DB ───────────────────────────────────────────────────

def query_cosmos(vector: list[float], author: Optional[str]) -> tuple[list[dict], float]:
    """查询 Cosmos DB for NoSQL 向量搜索。"""
    from azure.cosmos import CosmosClient

    endpoint = os.environ.get("AZURE_COSMOS_ENDPOINT")
    key = os.environ.get("AZURE_COSMOS_KEY")
    db_name = os.environ.get("AZURE_COSMOS_DATABASE", "poetry")
    container_name = os.environ.get("AZURE_COSMOS_CONTAINER", "poem_lines")
    if not endpoint or not key:
        return [], 0

    client = CosmosClient(endpoint, key)
    container = client.get_database_client(db_name).get_container_client(container_name)

    # Cosmos DB 向量搜索使用 VectorDistance 函数
    where_clause = f"AND c.author = '{author}'" if author else ""
    query = f"""
        SELECT TOP {TOP_K}
            c.text, c.title, c.author, c.dynasty,
            VectorDistance(c.embedding, @embedding) AS score
        FROM c
        WHERE 1=1 {where_clause}
        ORDER BY VectorDistance(c.embedding, @embedding)
    """

    start = time.perf_counter()
    items = list(container.query_items(
        query=query,
        parameters=[{"name": "@embedding", "value": vector}],
        enable_cross_partition_query=True,
    ))
    elapsed = (time.perf_counter() - start) * 1000

    results = [
        {"text": i["text"], "title": i["title"], "author": i["author"],
         "dynasty": i["dynasty"], "score": i.get("score")}
        for i in items
    ]
    return results, elapsed


# ─── pgvector ────────────────────────────────────────────────────

def query_pgvector(vector: list[float], author: Optional[str]) -> tuple[list[dict], float]:
    """查询 PostgreSQL + pgvector。"""
    import psycopg

    conninfo = psycopg.conninfo.make_conninfo(
        host=os.environ.get("PGHOST"),
        user=os.environ.get("PGUSER"),
        password=os.environ.get("PGPASSWORD"),
        dbname=os.environ.get("PGDATABASE", "poetry"),
        sslmode="require",
    )

    if not os.environ.get("PGHOST"):
        return [], 0

    embedding_str = "[" + ",".join(str(v) for v in vector) + "]"

    with psycopg.connect(conninfo) as conn:
        with conn.cursor() as cur:
            if author:
                # 预过滤：WHERE author = $1 ORDER BY embedding <=> $2
                query = """
                    SELECT text, title, author, dynasty,
                           embedding <=> %s::vector AS distance
                    FROM poem_lines
                    WHERE author = %s
                    ORDER BY embedding <=> %s::vector
                    LIMIT %s;
                """
                start = time.perf_counter()
                cur.execute(query, (embedding_str, author, embedding_str, TOP_K))
            else:
                query = """
                    SELECT text, title, author, dynasty,
                           embedding <=> %s::vector AS distance
                    FROM poem_lines
                    ORDER BY embedding <=> %s::vector
                    LIMIT %s;
                """
                start = time.perf_counter()
                cur.execute(query, (embedding_str, embedding_str, TOP_K))

            rows = cur.fetchall()
            elapsed = (time.perf_counter() - start) * 1000

    results = [
        {"text": r[0], "title": r[1], "author": r[2], "dynasty": r[3], "score": f"{r[4]:.4f}"}
        for r in rows
    ]
    return results, elapsed


# ─── Redis ───────────────────────────────────────────────────────

def query_redis(vector: list[float], author: Optional[str]) -> tuple[list[dict], float]:
    """查询 Redis 向量搜索。"""
    import redis as redis_lib
    from redis.commands.search.query import Query

    host = os.environ.get("REDIS_HOST")
    port = int(os.environ.get("REDIS_PORT", "6380"))
    password = os.environ.get("REDIS_PASSWORD")
    if not host or not password:
        return [], 0

    r = redis_lib.Redis(host=host, port=port, password=password, ssl=True, decode_responses=False)

    # 向量转 bytes
    vec_bytes = struct.pack(f"{len(vector)}f", *vector)

    # 构建查询
    if author:
        # 预过滤：@author:{李白} => [KNN 5 @embedding $vec]
        filter_str = f"@author:{{{author}}}"
        q = (
            Query(f"({filter_str})=>[KNN {TOP_K} @embedding $vec AS score]")
            .sort_by("score")
            .return_fields("text", "title", "author", "dynasty", "score")
            .dialect(2)
        )
    else:
        q = (
            Query(f"*=>[KNN {TOP_K} @embedding $vec AS score]")
            .sort_by("score")
            .return_fields("text", "title", "author", "dynasty", "score")
            .dialect(2)
        )

    start = time.perf_counter()
    result = r.ft("poetry-idx").search(q, query_params={"vec": vec_bytes})
    elapsed = (time.perf_counter() - start) * 1000

    results = []
    for doc in result.docs:
        results.append({
            "text": doc.text.decode() if isinstance(doc.text, bytes) else doc.text,
            "title": doc.title.decode() if isinstance(doc.title, bytes) else doc.title,
            "author": doc.author.decode() if isinstance(doc.author, bytes) else doc.author,
            "dynasty": doc.dynasty.decode() if isinstance(doc.dynasty, bytes) else doc.dynasty,
            "score": doc.score if hasattr(doc, "score") else "?",
        })
    return results, elapsed


# ─── 主入口 ──────────────────────────────────────────────────────

def main():
    parser = argparse.ArgumentParser(description="三层检索对比脚本（Demo 4 核心道具）")
    parser.add_argument("query", help="查询文本（诗句或描述）")
    parser.add_argument("--author", help="按作者过滤（如：李白、苏轼）")
    parser.add_argument("--compare", action="store_true",
                        help="对比预过滤 vs 后置过滤（需指定 --author）")
    parser.add_argument("--top-k", type=int, default=5, help="返回条数")
    args = parser.parse_args()

    global TOP_K
    TOP_K = args.top_k

    print(f"\n{BOLD}{'='*60}")
    print(f"三层检索对比 — Demo 4")
    print(f"{'='*60}{RESET}")
    print(f"查询: {CYAN}{args.query}{RESET}")
    if args.author:
        print(f"作者: {YELLOW}{args.author}{RESET}")
    print()

    # 生成查询向量
    print("生成查询向量…", end="", flush=True)
    t0 = time.perf_counter()
    vector = embed_query(args.query)
    embed_ms = (time.perf_counter() - t0) * 1000
    print(f" {CYAN}{embed_ms:.0f}ms{RESET}")

    layers = [
        ("Azure AI Search", lambda a: query_ai_search(vector, a, pre_filter=True)),
        ("Cosmos DB (NoSQL)", lambda a: query_cosmos(vector, a)),
        ("PostgreSQL + pgvector", lambda a: query_pgvector(vector, a)),
        ("Redis", lambda a: query_redis(vector, a)),
    ]

    if args.compare and args.author:
        # Demo 4 对比模式：预过滤 vs 后置过滤
        print(f"\n{BOLD}── 预过滤（filter 在向量搜索之前执行）──{RESET}")
        for name, fn in layers:
            try:
                results, elapsed = fn(args.author)
                print_results(name, results, elapsed, args.author)
            except Exception as e:
                print(f"\n  {BOLD}{name}{RESET}")
                print(f"  {RED}错误: {e}{RESET}")

        print(f"\n{BOLD}── 后置过滤（全局向量搜索 → 应用层按 author 过滤）──{RESET}")
        # AI Search 后置过滤
        try:
            results, elapsed = query_ai_search(vector, args.author, pre_filter=False)
            print_results("Azure AI Search (后置过滤)", results, elapsed, args.author)
        except Exception as e:
            print(f"  {RED}AI Search 后置过滤错误: {e}{RESET}")

        print(f"\n{BOLD}── 对比结论 ──{RESET}")
        print(f"  预过滤永远返回该作者的最近邻（AI Search filter / pgvector WHERE / Redis TAG）")
        print(f"  后置过滤在作者语料占比低时可能返回空（CloudBase 知识库即此行为）")
        print(f"  本仓实测：白居易占 0.57% 时，三分之一查询返回空，生成静默降级为无参照")

    else:
        # 标准模式
        for name, fn in layers:
            try:
                results, elapsed = fn(args.author)
                print_results(name, results, elapsed, args.author)
            except Exception as e:
                print(f"\n  {BOLD}{name}{RESET}")
                print(f"  {RED}跳过（未配置或连接失败）: {e}{RESET}")

    print(f"\n{BOLD}{'='*60}{RESET}\n")


if __name__ == "__main__":
    main()
