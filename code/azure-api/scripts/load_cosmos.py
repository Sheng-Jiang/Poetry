#!/usr/bin/env python3
"""
Cosmos DB for NoSQL 向量库灌入。

读取 embed_corpus.py 生成的 corpus_embedded.json，灌入 Cosmos DB。
Cosmos DB for NoSQL 支持向量搜索（vector indexing policy + VectorDistance）。

用法：
  export AZURE_COSMOS_ENDPOINT=https://<account>.documents.azure.com:443/
  export AZURE_COSMOS_KEY=<key>
  export AZURE_COSMOS_DATABASE=poetry
  export AZURE_COSMOS_CONTAINER=poem_lines
  python load_cosmos.py
"""

import json
import os
import sys

from azure.cosmos import CosmosClient, PartitionKey
from azure.cosmos.exceptions import CosmosResourceExistsError
from tqdm import tqdm

EMBED_DIM = 1536


def main():
    endpoint = os.environ.get("AZURE_COSMOS_ENDPOINT")
    key = os.environ.get("AZURE_COSMOS_KEY")
    db_name = os.environ.get("AZURE_COSMOS_DATABASE", "poetry")
    container_name = os.environ.get("AZURE_COSMOS_CONTAINER", "poem_lines")

    if not endpoint or not key:
        print("请设置 AZURE_COSMOS_ENDPOINT 和 AZURE_COSMOS_KEY")
        sys.exit(1)

    # 加载语料
    json_path = os.path.join(os.path.dirname(__file__), "corpus_embedded.json")
    if not os.path.exists(json_path):
        print(f"请先运行 embed_corpus.py 生成 {json_path}")
        sys.exit(1)

    with open(json_path, "r", encoding="utf-8") as f:
        units = json.load(f)
    print(f"加载 {len(units)} 条语料")

    # 初始化 Cosmos 客户端
    client = CosmosClient(endpoint, key)

    # 创建数据库
    try:
        db = client.create_database(db_name)
        print(f"创建数据库 '{db_name}'")
    except CosmosResourceExistsError:
        db = client.get_database_client(db_name)
        print(f"数据库 '{db_name}' 已存在")

    # 创建容器（带向量索引策略）
    # Cosmos DB for NoSQL 向量搜索需要在容器级别定义 vector embedding policy
    vector_embedding_policy = {
        "vectorEmbeddings": [
            {
                "path": "/embedding",
                "dataType": "float32",
                "distanceFunction": "cosine",
                "dimensions": EMBED_DIM,
            }
        ]
    }

    indexing_policy = {
        "includedPaths": [{"path": "/*"}],
        "excludedPaths": [{"path": "/embedding/*"}],
        "vectorIndexes": [{"path": "/embedding", "type": "quantizedFlat"}],
    }

    try:
        container = db.create_container(
            id=container_name,
            partition_key=PartitionKey(path="/author"),
            indexing_policy=indexing_policy,
            vector_embedding_policy=vector_embedding_policy,
        )
        print(f"创建容器 '{container_name}'")
    except CosmosResourceExistsError:
        container = db.get_container_client(container_name)
        print(f"容器 '{container_name}' 已存在")

    # 灌入数据
    uploaded = 0
    skipped = 0
    for unit in tqdm(units, desc="灌入 Cosmos DB"):
        doc = {
            "id": unit["id"],
            "text": unit["text"],
            "title": unit["title"],
            "author": unit["author"],
            "dynasty": unit["dynasty"],
            "source": unit["source"],
            "embedding": unit["embedding"],
        }
        try:
            container.upsert_item(doc)
            uploaded += 1
        except Exception as e:
            print(f"  跳过 {unit['id']}: {e}")
            skipped += 1

    print(f"\nCosmos DB 灌入完成：{uploaded} 条成功，{skipped} 条跳过")


if __name__ == "__main__":
    main()
