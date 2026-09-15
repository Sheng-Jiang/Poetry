#!/usr/bin/env python3
"""
PostgreSQL + pgvector 向量库灌入。

读取 embed_corpus.py 生成的 corpus_embedded.json，灌入 PostgreSQL。
需要先启用 pgvector 扩展。

用法：
  export PGHOST=<host>.postgres.database.azure.com
  export PGUSER=<user>
  export PGPASSWORD=<password>
  export PGDATABASE=poetry
  python load_pgvector.py
"""

import json
import os
import sys

import psycopg
from tqdm import tqdm

EMBED_DIM = 1536


def main():
    # 加载语料
    json_path = os.path.join(os.path.dirname(__file__), "corpus_embedded.json")
    if not os.path.exists(json_path):
        print(f"请先运行 embed_corpus.py 生成 {json_path}")
        sys.exit(1)

    with open(json_path, "r", encoding="utf-8") as f:
        units = json.load(f)
    print(f"加载 {len(units)} 条语料")

    # 连接数据库
    conninfo = psycopg.conninfo.make_conninfo(
        host=os.environ.get("PGHOST"),
        user=os.environ.get("PGUSER"),
        password=os.environ.get("PGPASSWORD"),
        dbname=os.environ.get("PGDATABASE", "poetry"),
        sslmode="require",
    )

    with psycopg.connect(conninfo) as conn:
        with conn.cursor() as cur:
            # 启用 pgvector 扩展
            cur.execute("CREATE EXTENSION IF NOT EXISTS vector;")
            conn.commit()
            print("pgvector 扩展已启用")

            # 创建表
            cur.execute(f"""
                CREATE TABLE IF NOT EXISTS poem_lines (
                    id TEXT PRIMARY KEY,
                    text TEXT NOT NULL,
                    title TEXT NOT NULL,
                    author TEXT NOT NULL,
                    dynasty TEXT NOT NULL,
                    source TEXT NOT NULL,
                    embedding vector({EMBED_DIM}) NOT NULL
                );
            """)

            # 创建索引
            # author 索引——预过滤查询 WHERE author = $1 ORDER BY embedding <=> $2
            cur.execute("""
                CREATE INDEX IF NOT EXISTS idx_poem_lines_author
                ON poem_lines (author);
            """)

            # HNSW 向量索引（cosine 距离）
            cur.execute(f"""
                CREATE INDEX IF NOT EXISTS idx_poem_lines_embedding
                ON poem_lines
                USING hnsw (embedding vector_cosine_ops)
                WITH (m = 16, ef_construction = 64);
            """)

            conn.commit()
            print("表和索引创建完成")

            # 灌入数据（upsert）
            uploaded = 0
            for unit in tqdm(units, desc="灌入 pgvector"):
                embedding_str = "[" + ",".join(str(v) for v in unit["embedding"]) + "]"
                cur.execute(
                    """
                    INSERT INTO poem_lines (id, text, title, author, dynasty, source, embedding)
                    VALUES (%s, %s, %s, %s, %s, %s, %s::vector)
                    ON CONFLICT (id) DO UPDATE SET
                        text = EXCLUDED.text,
                        title = EXCLUDED.title,
                        author = EXCLUDED.author,
                        dynasty = EXCLUDED.dynasty,
                        source = EXCLUDED.source,
                        embedding = EXCLUDED.embedding;
                    """,
                    (
                        unit["id"],
                        unit["text"],
                        unit["title"],
                        unit["author"],
                        unit["dynasty"],
                        unit["source"],
                        embedding_str,
                    ),
                )
                uploaded += 1

            conn.commit()
            print(f"\npgvector 灌入完成：{uploaded} 条")

            # 验证
            cur.execute("SELECT COUNT(*) FROM poem_lines;")
            count = cur.fetchone()[0]
            print(f"表中总计 {count} 条记录")

            # 验证预过滤查询可用
            cur.execute(
                "SELECT DISTINCT author, COUNT(*) FROM poem_lines GROUP BY author ORDER BY COUNT(*) DESC LIMIT 10;"
            )
            print("\n各作者语料分布（前 10）：")
            for row in cur.fetchall():
                print(f"  {row[0]}: {row[1]} 条")


if __name__ == "__main__":
    main()
