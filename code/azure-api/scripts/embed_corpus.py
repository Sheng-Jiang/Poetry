#!/usr/bin/env python3
"""
语料 embedding 重算 + Azure AI Search 索引灌入。

从 GitHub chinese-poetry 拉取同源数据（唐诗三百首/宋词三百首/全宋词/全唐诗），
保留 buildKbFiles.ts 的均衡逻辑（POET_TARGET=120），
用 Azure OpenAI text-embedding-3-small（1536维）重算 embedding，
写入 Azure AI Search 索引。

用法：
  export AZURE_OPENAI_ENDPOINT=https://<resource>.openai.azure.com
  export AZURE_OPENAI_API_KEY=<key>
  export AZURE_EMBEDDING_DEPLOYMENT=text-embedding-3-small
  export AZURE_SEARCH_ENDPOINT=https://<resource>.search.windows.net
  export AZURE_SEARCH_API_KEY=<key>
  python embed_corpus.py

环境变量全部从 .env 或 shell 读取，不硬编码资源名。
"""

import argparse
import hashlib
import json
import os
import re
import sys
import time
from typing import Any

class HttpNotFound(Exception):
    """用于标识预期的分片超出范围（HTTP 404）"""
    pass

import opencc
import requests

def _load_local_settings():
    settings_path = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "local.settings.json"))
    if os.path.exists(settings_path):
        try:
            with open(settings_path, "r", encoding="utf-8") as f:
                data = json.load(f)
                values = data.get("Values", {})
                for k, v in values.items():
                    if k not in os.environ and v:
                        os.environ[k] = str(v)
        except Exception:
            pass

_load_local_settings()
from azure.core.credentials import AzureKeyCredential
from azure.core.exceptions import ResourceNotFoundError
from azure.search.documents import SearchClient
from azure.search.documents.indexes import SearchIndexClient
from azure.search.documents.indexes.models import (
    SearchableField,
    SearchField,
    SearchFieldDataType,
    SearchIndex,
    SimpleField,
    VectorSearch,
    HnswAlgorithmConfiguration,
    VectorSearchProfile,
)
from openai import AzureOpenAI
from tqdm import tqdm

# ─── 配置 ─────────────────────────────────────────────────────────
EMBED_BATCH_SIZE = 50  # 与 web-api/src/ingest.ts 一致
EMBED_DIM = 1536  # text-embedding-3-small 的维度
POET_TARGET = 120  # 每位出场诗人的目标篇数（与 buildKbFiles.ts 一致）

# 应用支持的近体诗字数（packages/core/src/intentDetector.ts FORM_BY_COUNT）
SUPPORTED_FORM_CHARS = {20, 28, 40, 56}

SOURCES = [
    {
        "name": "唐诗三百首",
        "dynasty": "唐",
        "url": "https://raw.githubusercontent.com/chinese-poetry/chinese-poetry/master/%E5%85%A8%E5%94%90%E8%AF%97/%E5%94%90%E8%AF%97%E4%B8%89%E7%99%BE%E9%A6%96.json",
    },
    {
        "name": "宋词三百首",
        "dynasty": "宋",
        "url": "https://raw.githubusercontent.com/chinese-poetry/chinese-poetry/master/%E5%AE%8B%E8%AF%8D/%E5%AE%8B%E8%AF%8D%E4%B8%89%E7%99%BE%E9%A6%96.json",
    },
]

EXTRA_SOURCES = [
    {
        "name": "全宋词",
        "dynasty": "宋",
        "base": "https://raw.githubusercontent.com/chinese-poetry/chinese-poetry/master/%E5%AE%8B%E8%AF%8D/ci.song.",
        "max": 21000,
        "authors": ["苏轼", "李清照"],
    },
    {
        "name": "全唐诗",
        "dynasty": "唐",
        "base": "https://raw.githubusercontent.com/chinese-poetry/chinese-poetry/master/%E5%85%A8%E5%94%90%E8%AF%97/poet.tang.",
        "max": 57000,
        "authors": ["李白", "白居易"],
    },
]
SHARD_STEP = 1000

# 繁→简转换
converter = opencc.OpenCC("t2s")


def to_simplified(text: str) -> str:
    return converter.convert(text)


def body_key(body: str) -> str:
    """去重键：抹掉全部空白后的正文。"""
    return re.sub(r"\s+", "", body)


def count_hanzi(text: str) -> int:
    """只数汉字。"""
    return len(re.findall(r"[\u4e00-\u9fff]", text))


def is_supported_form(body: str) -> bool:
    return count_hanzi(body) in SUPPORTED_FORM_CHARS


def pick(items: list, k: int) -> list:
    """等距抽样取 k 条（与 buildKbFiles.ts 的 pick 函数一致）。"""
    if len(items) <= k:
        return items
    return [items[int(i * len(items) / k)] for i in range(k)]


def fetch_json(url: str, label: str, retries: int = 4) -> list:
    """带重试的 JSON 下载。区分 404 与偶发网络异常。"""
    last_err = None
    for attempt in range(1, retries + 1):
        try:
            resp = requests.get(url, timeout=30)
            if resp.status_code == 404:
                raise HttpNotFound(f"404 Not Found: {url}")
            if resp.ok:
                return resp.json()
            if attempt == retries:
                raise RuntimeError(f"HTTP {resp.status_code} 下载失败: {url}")
        except HttpNotFound:
            raise
        except Exception as e:
            last_err = e
            if attempt == retries:
                raise RuntimeError(f"下载失败 {label}: {e}") from e
        time.sleep(1.5 * attempt)
    raise RuntimeError(f"下载失败 {label}: {last_err}")


def to_body(poem: dict) -> str:
    paragraphs = poem.get("paragraphs", [])
    lines = []
    for p in paragraphs:
        text = to_simplified(p).strip()
        if len(text) >= 4:
            lines.append(text)
    return "\n".join(lines)


def make_id(source_name: str, text: str) -> str:
    return hashlib.sha1(f"{source_name}|{text}".encode()).hexdigest()


# ─── 数据收集（与 buildKbFiles.ts / ingest.ts 同源同逻辑） ──────

def collect_corpus() -> list[dict]:
    """收集并配平语料，返回 [{id, text, title, author, dynasty, source}, ...]"""
    seen: set[str] = set()
    already: dict[str, int] = {}  # 各出场诗人在三百首里已有多少首
    all_units: list[dict] = []

    # ─── 三百首（基础语料）───
    for src in SOURCES:
        poems = fetch_json(src["url"], src["name"])
        for poem in poems:
            title = to_simplified(poem.get("title", "") or poem.get("rhythmic", "")).strip()
            author = to_simplified(poem.get("author", "")).strip()
            body = to_body(poem)
            if not body:
                continue
            key = body_key(body)
            if key in seen:
                continue
            seen.add(key)
            already[author] = already.get(author, 0) + 1
            # 按段/行切分（与 ingest.ts 一致，每段一条）
            for para in body.split("\n"):
                text = para.strip()
                if len(text) < 4:
                    continue
                uid = make_id(src["name"], text)
                all_units.append({
                    "id": uid,
                    "text": text,
                    "title": title,
                    "author": author,
                    "dynasty": src["dynasty"],
                    "source": src["name"],
                })
        print(f"  {src['name']}: {len(poems)} 首")

    # ─── 补充语料（全宋词/全唐诗，按诗人配平）───
    for src in EXTRA_SOURCES:
        pool: dict[str, list[dict]] = {a: [] for a in src["authors"]}
        duplicates = 0

        for idx in range(0, src["max"] + 1, SHARD_STEP):
            url = f"{src['base']}{idx}.json"
            try:
                poems = fetch_json(url, f"{src['name']} {idx}")
            except HttpNotFound:
                break  # 预期内的超出分片范围
            except Exception as err:
                raise RuntimeError(
                    f"{src['name']} shard {idx} 下载失败，未生成完整语料: {err}"
                ) from err
            for poem in poems:
                author = to_simplified(poem.get("author", "")).strip()
                if author not in pool:
                    continue
                body = to_body(poem)
                if not body:
                    continue
                key = body_key(body)
                if key in seen:
                    duplicates += 1
                    continue
                seen.add(key)
                title = to_simplified(
                    poem.get("title", "") or poem.get("rhythmic", "")
                ).strip()
                pool[author].append({
                    "body": body,
                    "title": title,
                    "author": author,
                    "dynasty": src["dynasty"],
                    "source": src["name"],
                })
            sys.stderr.write(".")
            sys.stderr.flush()
        sys.stderr.write("\n")

        for author in src["authors"]:
            candidates = pool[author]
            have = already.get(author, 0)
            need = max(0, POET_TARGET - have)

            # 按正文排序（可复现性），优先近体诗形制
            candidates.sort(key=lambda x: x["body"])
            preferred = [c for c in candidates if is_supported_form(c["body"])]
            rest = [c for c in candidates if not is_supported_form(c["body"])]
            chosen = pick(preferred, need)
            if len(chosen) < need:
                chosen.extend(pick(rest, need - len(chosen)))

            for c in chosen:
                for para in c["body"].split("\n"):
                    text = para.strip()
                    if len(text) < 4:
                        continue
                    uid = make_id(c["source"], text)
                    all_units.append({
                        "id": uid,
                        "text": text,
                        "title": c["title"],
                        "author": c["author"],
                        "dynasty": c["dynasty"],
                        "source": c["source"],
                    })
            print(
                f"  {src['name']}/{author}: 选 {len(chosen)} "
                f"（候选 {len(candidates)}，已有 {have}，合计 {len(chosen) + have}）"
            )
        print(f"  {src['name']}: 与已有语料重复剔除 {duplicates} 首")

    # 按 id 去重（同一段可能出现在不同诗里）
    by_id: dict[str, dict] = {}
    for u in all_units:
        by_id[u["id"]] = u

    units = list(by_id.values())
    print(f"\n总计 {len(units)} 条语料")

    # 完整性校验与断言：避免因网络中断生成残缺语料
    for author in ["李白", "白居易", "苏轼", "李清照"]:
        author_units = [u for u in units if u["author"] == author]
        if not author_units:
            raise AssertionError(f"语料异常：缺少出场诗人 {author} 的语料")

    if len(units) < 2000:
        raise AssertionError(f"语料切片总数过低 ({len(units)} < 2000)，可能由于下载中断导致")

    return units


# ─── Embedding 计算 ──────────────────────────────────────────────

def compute_embeddings(units: list[dict]) -> list[dict]:
    """为每条语料计算 embedding，返回带 embedding 字段的列表。"""
    endpoint = os.environ.get("AZURE_OPENAI_ENDPOINT")
    api_key = os.environ.get("AZURE_OPENAI_API_KEY")
    deployment = os.environ.get("AZURE_EMBEDDING_DEPLOYMENT", "text-embedding-3-small")

    if not endpoint:
        raise RuntimeError("请设置 AZURE_OPENAI_ENDPOINT")
    if not api_key:
        raise RuntimeError("请设置 AZURE_OPENAI_API_KEY")

    client = AzureOpenAI(
        azure_endpoint=endpoint,
        api_key=api_key,
        api_version="2024-12-01-preview",
    )

    results = []
    for i in tqdm(range(0, len(units), EMBED_BATCH_SIZE), desc="Embedding"):
        batch = units[i : i + EMBED_BATCH_SIZE]
        texts = [u["text"] for u in batch]

        # 重试逻辑
        for attempt in range(3):
            try:
                resp = client.embeddings.create(model=deployment, input=texts)
                break
            except Exception as e:
                if attempt == 2:
                    raise
                print(f"  Embedding 失败，{1.5 * (attempt + 1):.0f}s 后重试: {e}")
                time.sleep(1.5 * (attempt + 1))

        for j, emb in enumerate(resp.data):
            unit = batch[j].copy()
            unit["embedding"] = emb.embedding
            results.append(unit)

    print(f"Embedding 完成：{len(results)} 条，每条 {EMBED_DIM} 维")
    return results


# ─── Azure AI Search 索引创建与灌入 ─────────────────────────────

def create_or_update_index(recreate: bool = False):
    """创建/更新 Azure AI Search 索引。若 recreate 为 True 则先删除再重建。"""
    endpoint = os.environ.get("AZURE_SEARCH_ENDPOINT")
    api_key = os.environ.get("AZURE_SEARCH_API_KEY")
    index_name = os.environ.get("AZURE_SEARCH_INDEX_NAME", "poetry-corpus")

    if not endpoint or not api_key:
        raise RuntimeError("请设置 AZURE_SEARCH_ENDPOINT 和 AZURE_SEARCH_API_KEY")

    index_client = SearchIndexClient(endpoint, AzureKeyCredential(api_key))

    if recreate:
        try:
            index_client.delete_index(index_name)
            print(f"旧索引 '{index_name}' 已删除（--recreate-index）")
        except ResourceNotFoundError:
            print(f"旧索引 '{index_name}' 不存在，将直接创建（--recreate-index）")
        except Exception as e:
            raise RuntimeError(f"删除旧索引 '{index_name}' 失败: {e}") from e

    fields = [
        SimpleField(name="id", type=SearchFieldDataType.String, key=True),
        SearchableField(name="text", type=SearchFieldDataType.String),
        SearchableField(name="title", type=SearchFieldDataType.String),
        # author 用 filterable 以支持预过滤（Demo 4 核心）
        SimpleField(
            name="author",
            type=SearchFieldDataType.String,
            filterable=True,
        ),
        SimpleField(
            name="dynasty",
            type=SearchFieldDataType.String,
            filterable=True,
        ),
        SimpleField(name="source", type=SearchFieldDataType.String, filterable=True),
        SearchField(
            name="embedding",
            type=SearchFieldDataType.Collection(SearchFieldDataType.Single),
            searchable=True,
            vector_search_dimensions=EMBED_DIM,
            vector_search_profile_name="poetry-vector-profile",
        ),
    ]

    vector_search = VectorSearch(
        algorithms=[HnswAlgorithmConfiguration(name="poetry-hnsw")],
        profiles=[
            VectorSearchProfile(
                name="poetry-vector-profile",
                algorithm_configuration_name="poetry-hnsw",
            )
        ],
    )

    index = SearchIndex(
        name=index_name,
        fields=fields,
        vector_search=vector_search,
    )

    index_client.create_or_update_index(index)
    print(f"索引 '{index_name}' 创建/更新完成")
    return index_name


def upload_to_search(units: list[dict], index_name: str, clean_stale: bool = True):
    """将带 embedding 的语料上传到 AI Search，并清理过时文档确保全量替换等幂。"""
    endpoint = os.environ.get("AZURE_SEARCH_ENDPOINT")
    api_key = os.environ.get("AZURE_SEARCH_API_KEY")

    if not endpoint or not api_key:
        raise RuntimeError("请设置 AZURE_SEARCH_ENDPOINT 和 AZURE_SEARCH_API_KEY")

    client = SearchClient(endpoint, index_name, AzureKeyCredential(api_key))

    new_ids = {u["id"] for u in units}

    # 清理已存在于索引但不在新语料中的陈旧文档
    if clean_stale:
        print("正在检索 AI Search 中的现有文档以清理陈旧数据...")
        try:
            existing_ids = set()
            results = client.search(search_text="*", select=["id"])
            for doc in results:
                existing_ids.add(doc["id"])
            stale_ids = existing_ids - new_ids
            if stale_ids:
                print(f"发现 {len(stale_ids)} 条陈旧文档，正在从索引中删除...")
                stale_list = list(stale_ids)
                delete_batch_size = 500
                for i in range(0, len(stale_list), delete_batch_size):
                    batch = [{"id": sid} for sid in stale_list[i : i + delete_batch_size]]
                    client.delete_documents(batch)
                print(f"已清理 {len(stale_ids)} 条陈旧文档")
            else:
                print("未发现陈旧文档，索引保持干净")
        except ResourceNotFoundError:
            print(f"索引 '{index_name}' 尚无文档或正在初始化，跳过陈旧文档清理")
        except Exception as e:
            raise RuntimeError(
                f"无法完成 Azure AI Search 陈旧文档清理，已中止上传: {e}"
            ) from e

    # 分批上传（AI Search 每批最多 1000 文档）
    batch_size = 500
    uploaded = 0
    for i in tqdm(range(0, len(units), batch_size), desc="上传 AI Search"):
        batch = units[i : i + batch_size]
        docs = [
            {
                "id": u["id"],
                "text": u["text"],
                "title": u["title"],
                "author": u["author"],
                "dynasty": u["dynasty"],
                "source": u["source"],
                "embedding": u["embedding"],
            }
            for u in batch
        ]
        result = client.upload_documents(docs)
        uploaded += sum(1 for r in result if r.succeeded)

    print(f"AI Search 上传完成：{uploaded}/{len(units)} 条成功")


# ─── 导出为 JSON（供其他装载脚本复用） ───────────────────────────

def save_corpus_json(units: list[dict], path: str):
    """保存带 embedding 的语料为 JSON（供 load_cosmos/pgvector/redis 使用）。"""
    # embedding 转为 list（JSON 序列化）
    serializable = []
    for u in units:
        item = {k: v for k, v in u.items() if k != "embedding"}
        if "embedding" in u:
            item["embedding"] = u["embedding"] if isinstance(u["embedding"], list) else u["embedding"].tolist()
        serializable.append(item)

    with open(path, "w", encoding="utf-8") as f:
        json.dump(serializable, f, ensure_ascii=False)
    print(f"语料 JSON 已保存到 {path}（{len(serializable)} 条）")


# ─── 入口 ────────────────────────────────────────────────────────

def main():
    parser = argparse.ArgumentParser(description="语料收集、Embedding重算与Azure AI Search灌入")
    parser.add_argument("--collect-only", action="store_true", help="仅收集并验证语料数据，不调用云端Embedding与上传")
    parser.add_argument("--dry-run", action="store_true", help="收集语料并显示统计信息后退出")
    parser.add_argument("--recreate-index", action="store_true", help="在上传前删除并重新创建AI Search索引")
    args = parser.parse_args()

    print("=== 语料收集 ===")
    units = collect_corpus()

    json_path = os.path.join(os.path.dirname(__file__), "corpus.json")
    save_corpus_json(units, json_path)

    if args.collect_only or args.dry_run:
        print(f"\n[OK] 语料收集与校验成功，共 {len(units)} 条。已保存到 {json_path}")
        return

    print("\n=== 计算 Embedding ===")
    embedded = compute_embeddings(units)

    print("\n=== 创建/更新 AI Search 索引 ===")
    index_name = create_or_update_index(recreate=args.recreate_index)

    print("\n=== 上传到 AI Search ===")
    upload_to_search(embedded, index_name, clean_stale=True)

    # 保存 JSON 供其他装载脚本使用
    embedded_json_path = os.path.join(os.path.dirname(__file__), "corpus_embedded.json")
    save_corpus_json(embedded, embedded_json_path)

    print("\n=== 完成 ===")


if __name__ == "__main__":
    main()
