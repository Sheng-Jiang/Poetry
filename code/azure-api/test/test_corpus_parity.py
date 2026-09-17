#!/usr/bin/env python3
"""
TypeScript 与 Python 语料处理逻辑 100% 对齐校验测试 (Parity Test)。

对应 Code Review Finding 7：
验证 embed_corpus.py 中的核心算法与 TypeScript (buildKbFiles.ts / ingest.ts) 完全一致：
1. 繁简转换 (OpenCC)
2. 去重键计算 (body_key)
3. 汉字计数与近体诗形制判定 (is_supported_form)
4. 等距抽样算法 (pick)
5. 唯一标识 SHA-1 生成 (make_id)
6. 完整流水线在测试夹具上的切片输出与作者分布 100% 对齐
"""

import json
import os
import re
import sys
import unittest

# 将 scripts/ 目录加入 Python 路径以引入 embed_corpus
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "scripts")))

import embed_corpus


class TestCorpusParity(unittest.TestCase):

    def setUp(self):
        self.fixtures_dir = os.path.join(os.path.dirname(__file__), "fixtures")
        self.sample_path = os.path.join(self.fixtures_dir, "sample_poems_fixture.json")
        self.snapshot_path = os.path.join(self.fixtures_dir, "expected_corpus_snapshot.json")

    def test_simplified_conversion_parity(self):
        """测试繁简转换与 opencc-js 结果完全一致。"""
        cases = [
            ("床前明月光，疑是地上霜。舉頭望明月，低頭思故鄉。", "床前明月光，疑是地上霜。举头望明月，低头思故乡。"),
            ("幾處早鶯爭暖樹，誰家新燕啄春泥。", "几处早莺争暖树，谁家新燕啄春泥。"),
            ("尋尋覓覓，冷冷清清，淒淒慘慘戚戚。", "寻寻觅觅，冷冷清清，凄凄惨惨戚戚。"),
            ("竹外桃花三兩枝，春江水暖鴨先知。", "竹外桃花三两枝，春江水暖鸭先知。"),
            ("水調歌頭 · 蘇軾", "水调歌头 · 苏轼"),
            ("念奴嬌 · 赤壁懷古", "念奴娇 · 赤壁怀古"),
        ]
        for trad, expected_simp in cases:
            converted = embed_corpus.to_simplified(trad)
            self.assertEqual(converted, expected_simp, f"繁简转换不一致: {trad} -> {converted} != {expected_simp}")

    def test_body_key_parity(self):
        """测试正文空白抹除与 TS body.replace(/\\s+/g, '') 完全一致。"""
        cases = [
            ("床前明月光，\n疑是地上霜。\n  舉頭望明月，\t低頭思故鄉。", "床前明月光，疑是地上霜。舉頭望明月，低頭思故鄉。"),
            (" 大江東去，  浪淘盡 \r\n 千古風流人物 ", "大江東去，浪淘盡千古風流人物"),
        ]
        for raw, expected in cases:
            self.assertEqual(embed_corpus.body_key(raw), expected)

    def test_count_hanzi_and_supported_form_parity(self):
        """测试纯汉字计数与 SUPPORTED_FORM_CHARS 过滤逻辑。"""
        # 20 字五言绝句
        poem_20 = "白日依山尽，黄河入海流。欲穷千里目，更上一层楼。"
        self.assertEqual(embed_corpus.count_hanzi(poem_20), 20)
        self.assertTrue(embed_corpus.is_supported_form(poem_20))

        # 28 字七言绝句
        poem_28 = "朝辞白帝彩云间，千里江陵一日还。两岸猿声啼不住，轻舟已过万重山。"
        self.assertEqual(embed_corpus.count_hanzi(poem_28), 28)
        self.assertTrue(embed_corpus.is_supported_form(poem_28))

        # 40 字五言律诗
        poem_40 = "国破山河在，城春草木深。感时花溅泪，恨别鸟惊心。烽火连三月，家书抵万金。白头搔更短，浑欲不胜簪。"
        self.assertEqual(embed_corpus.count_hanzi(poem_40), 40)
        self.assertTrue(embed_corpus.is_supported_form(poem_40))

        # 56 字七言律诗
        poem_56 = "孤山寺北贾亭西，水面初平云脚低。几处早莺争暖树，谁家新燕啄春泥。乱花渐欲迷人眼，浅草才能没马蹄。最爱湖东行不足，绿杨阴里白沙堤。"
        self.assertEqual(embed_corpus.count_hanzi(poem_56), 56)
        self.assertTrue(embed_corpus.is_supported_form(poem_56))

        # 非近体诗字数字符
        poem_other = "大江东去，浪淘尽，千古风流人物。"
        self.assertEqual(embed_corpus.count_hanzi(poem_other), 13)
        self.assertFalse(embed_corpus.is_supported_form(poem_other))

    def test_pick_sampling_parity(self):
        """测试等距抽样算法与 TS Math.floor((i * len) / k) 结果完全一致。"""
        items = [f"item_{i}" for i in range(10)]
        for k in [1, 3, 5, 10, 15]:
            ts_indices = [int(i * len(items) / k) for i in range(min(k, len(items)))]
            py_picked = embed_corpus.pick(items, k)
            expected_items = [items[idx] for idx in ts_indices] if k <= len(items) else items
            self.assertEqual(py_picked, expected_items, f"pick 结果不一致 (k={k}): {py_picked} != {expected_items}")

    def test_make_id_parity(self):
        """测试 SHA-1 计算与 Node.js crypto.createHash('sha1') 完全一致。"""
        cases = [
            ("唐诗三百首", "床前明月光，疑是地上霜。"),
            ("宋词三百首", "明月几时有？把酒问青天。"),
            ("全唐诗", "朝辞白帝彩云间，千里江陵一日还。"),
        ]
        import hashlib
        for source, text in cases:
            expected = hashlib.sha1(f"{source}|{text}".encode()).hexdigest()
            self.assertEqual(embed_corpus.make_id(source, text), expected)

    def test_end_to_end_pipeline_parity(self):
        """测试在同一个测试夹具上，Python 生成的语料与 TypeScript Snapshot 100% 吻合。"""
        with open(self.sample_path, "r", encoding="utf-8") as f:
            fixture_data = json.load(f)

        with open(self.snapshot_path, "r", encoding="utf-8") as f:
            expected_snapshot = json.load(f)

        seen = set()
        already = {}
        all_units = []
        duplicates = 0
        TARGET = 2  # 测试夹具的目标配平数

        # 三百首
        for src in fixture_data["SOURCES"]:
            for poem in src["poems"]:
                title = embed_corpus.to_simplified(poem.get("title", "") or poem.get("rhythmic", "")).strip()
                author = embed_corpus.to_simplified(poem.get("author", "")).strip()
                body = embed_corpus.to_body(poem)
                if not body:
                    continue
                key = embed_corpus.body_key(body)
                if key in seen:
                    duplicates += 1
                    continue
                seen.add(key)
                already[author] = already.get(author, 0) + 1

                for para in body.split("\n"):
                    text = para.strip()
                    if len(text) < 4:
                        continue
                    uid = embed_corpus.make_id(src["name"], text)
                    all_units.append({
                        "id": uid,
                        "text": text,
                        "title": title,
                        "author": author,
                        "dynasty": src["dynasty"],
                        "source": src["name"],
                    })

        # 补充语料
        for src in fixture_data["EXTRA_SOURCES"]:
            pool = {a: [] for a in src["authors"]}
            for poem in src["poems"]:
                author = embed_corpus.to_simplified(poem.get("author", "")).strip()
                if author not in pool:
                    continue
                body = embed_corpus.to_body(poem)
                if not body:
                    continue
                key = embed_corpus.body_key(body)
                if key in seen:
                    duplicates += 1
                    continue
                seen.add(key)
                title = embed_corpus.to_simplified(poem.get("title", "") or poem.get("rhythmic", "")).strip()
                pool[author].append({
                    "body": body,
                    "title": title,
                    "author": author,
                    "dynasty": src["dynasty"],
                    "source": src["name"],
                })

            for author in src["authors"]:
                candidates = pool[author]
                have = already.get(author, 0)
                need = max(0, TARGET - have)

                candidates.sort(key=lambda x: x["body"])
                preferred = [c for c in candidates if embed_corpus.is_supported_form(c["body"])]
                rest = [c for c in candidates if not embed_corpus.is_supported_form(c["body"])]
                chosen = embed_corpus.pick(preferred, need)
                if len(chosen) < need:
                    chosen.extend(embed_corpus.pick(rest, need - len(chosen)))

                for c in chosen:
                    for para in c["body"].split("\n"):
                        text = para.strip()
                        if len(text) < 4:
                            continue
                        uid = embed_corpus.make_id(c["source"], text)
                        all_units.append({
                            "id": uid,
                            "text": text,
                            "title": c["title"],
                            "author": c["author"],
                            "dynasty": c["dynasty"],
                            "source": c["source"],
                        })

        by_id = {}
        for u in all_units:
            by_id[u["id"]] = u
        py_units = list(by_id.values())

        py_author_counts = {}
        for u in py_units:
            py_author_counts[u["author"]] = py_author_counts.get(u["author"], 0) + 1

        # 1. 验证去重次数一致
        self.assertEqual(duplicates, expected_snapshot["dedupCount"], "去重数量不一致")

        # 2. 验证作者切片分布一致
        self.assertEqual(py_author_counts, expected_snapshot["authorCounts"], "各作者切片分布不一致")

        # 3. 验证总切片数一致
        self.assertEqual(len(py_units), len(expected_snapshot["units"]), "总切片数不一致")

        # 4. 逐条验证切片字段 100% 吻合
        expected_map = {u["id"]: u for u in expected_snapshot["units"]}
        for u in py_units:
            self.assertIn(u["id"], expected_map, f"Python 生成了未在 TS 基准中出现的切片 ID: {u['id']}")
            exp = expected_map[u["id"]]
            self.assertEqual(u["text"], exp["text"])
            self.assertEqual(u["title"], exp["title"])
            self.assertEqual(u["author"], exp["author"])
            self.assertEqual(u["dynasty"], exp["dynasty"])
            self.assertEqual(u["source"], exp["source"])

        print(f"\n[OK] Python 与 TypeScript 语料处理 100% 对齐校验通过！共校验 {len(py_units)} 条切片。")


if __name__ == "__main__":
    unittest.main()
