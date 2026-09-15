#!/usr/bin/env python3
"""
Redis 向量索引灌入。

读取 embed_corpus.py 生成的 corpus_embedded.json，灌入 Redis Enterprise
（或 Redis Stack）。用 RediSearch 的向量搜索功能。

用法：
  export REDIS_HOST=<host>.redis.cache.windows.net
  export REDIS_PORT=6380
  export REDIS_PASSWORD=<key>
  python load_redis.py
"""

import json
import os
import sys
import struct

import numpy as np
import redis
from redis.commands.search.field import TagField, TextField, VectorField
from redis.commands.search.indexDefinition import IndexDefinition, IndexType
from tqdm import tqdm

EMBED_DIM = 1536
INDEX_NAME = "poetry-idx"
KEY_PREFIX = "poem:"


def float_list_to_bytes(floats: list[float]) -> bytes:
    """将 float 列表转换为 Redis 向量搜索所需的 bytes 格式。"""
    return struct.pack(f"{len(floats)}f", *floats)


def main():
    host = os.environ.get("REDIS_HOST")
    port = int(os.environ.get("REDIS_PORT", "6380"))
    password = os.environ.get("REDIS_PASSWORD")

    if not host or not password:
        print("请设置 REDIS_HOST 和 REDIS_PASSWORD")
        sys.exit(1)

    # 加载语料
    json_path = os.path.join(os.path.dirname(__file__), "corpus_embedded.json")
    if not os.path.exists(json_path):
        print(f"请先运行 embed_corpus.py 生成 {json_path}")
        sys.exit(1)

    with open(json_path, "r", encoding="utf-8") as f:
        units = json.load(f)
    print(f"加载 {len(units)} 条语料")

    # 连接 Redis
    r = redis.Redis(
        host=host,
        port=port,
        password=password,
        ssl=True,
        decode_responses=False,  # 向量数据需要 bytes
    )
    r.ping()
    print("Redis 连接成功")

    # 删除旧索引（如果存在）
    try:
        r.ft(INDEX_NAME).dropindex(delete_documents=True)
        print(f"已删除旧索引 '{INDEX_NAME}'")
    except redis.exceptions.ResponseError:
        pass

    # 创建索引
    # author 用 TAG 字段以支持精确过滤：@author:{李白}
    schema = (
        TextField("text"),
        TextField("title"),
        TagField("author"),  # TAG 支持精确匹配过滤（Demo 4 预过滤）
        TagField("dynasty"),
        TagField("source"),
        VectorField(
            "embedding",
            "HNSW",
            {
                "TYPE": "FLOAT32",
                "DIM": EMBED_DIM,
                "DISTANCE_METRIC": "COSINE",
                "M": 16,
                "EF_CONSTRUCTION": 200,
            },
        ),
    )

    definition = IndexDefinition(prefix=[KEY_PREFIX], index_type=IndexType.HASH)
    r.ft(INDEX_NAME).create_index(fields=schema, definition=definition)
    print(f"索引 '{INDEX_NAME}' 创建完成")

    # 灌入数据
    pipe = r.pipeline(transaction=False)
    batch_size = 100
    uploaded = 0

    for i, unit in enumerate(tqdm(units, desc="灌入 Redis")):
        key = f"{KEY_PREFIX}{unit['id']}"
        embedding_bytes = float_list_to_bytes(unit["embedding"])

        pipe.hset(
            key,
            mapping={
                "text": unit["text"].encode("utf-8"),
                "title": unit["title"].encode("utf-8"),
                "author": unit["author"].encode("utf-8"),
                "dynasty": unit["dynasty"].encode("utf-8"),
                "source": unit["source"].encode("utf-8"),
                "embedding": embedding_bytes,
            },
        )
        uploaded += 1

        if (i + 1) % batch_size == 0:
            pipe.execute()
            pipe = r.pipeline(transaction=False)

    # 处理最后一批
    pipe.execute()
    print(f"\nRedis 灌入完成：{uploaded} 条")

    # 验证
    info = r.ft(INDEX_NAME).info()
    print(f"索引文档数：{info.get('num_docs', 'unknown')}")


if __name__ == "__main__":
    main()
