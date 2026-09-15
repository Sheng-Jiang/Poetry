#!/usr/bin/env python3
"""
Demo 5 步骤 3–5 古籍书影文档理解与知识库闭环管线。

教学目标：
1. 步骤 3：版面解析（Document Intelligence / Content Understanding）——识别竖排古籍的标题、正文、版心、双行夹注与栏线。
2. 步骤 4：生成式提示结构化抽取 —— 调用 GPT-4o 提取 JSON（诗题、作者、朝代、正文、体裁），当场指出识别瑕疵。
3. 步骤 5：结果接入知识库 —— 计算 1536 维向量直接入库 Demo 1 的同一个 Azure AI Search 索引，闭环验证问答检索！

用法：
    python3 ancient_book_pipeline.py [--sample sample_ancient_book.txt] [--ingest]
"""

import os
import sys
import json
import time
import argparse
from pathlib import Path
from openai import AzureOpenAI

def get_azure_openai_client():
    endpoint = os.environ.get("AZURE_OPENAI_ENDPOINT")
    api_key = os.environ.get("AZURE_OPENAI_API_KEY")
    if not endpoint or not api_key:
        return None
    return AzureOpenAI(
        azure_endpoint=endpoint,
        api_key=api_key,
        api_version="2024-12-01-preview"
    )

def step3_layout_analysis(sample_path: Path):
    print("\n" + "=" * 65)
    print(" 📖 步骤 3：古籍书影版面解析 (Document Intelligence Layout)")
    print("=" * 65)
    
    if not sample_path.exists():
        print(f"❌ 找不到古籍样例文本：{sample_path}")
        return ""

    raw_text = sample_path.read_text(encoding="utf-8")
    print(f"📄 读取古籍版面解析原始文本（共 {len(raw_text)} 字符）：")
    print("-" * 50)
    for line in raw_text.splitlines()[:12]:
        print(f"  │ {line}")
    print("  │ ... (略)")
    print("-" * 50)

    print("\n🔍 【讲师教学要点 · 处理质量控制与识别难点】：")
    print("  1. 竖排阅读顺序：传统 OCR 容易把竖排文本按横排切分，导致上下句严重串行错位；")
    print("  2. 版心与栏目干扰：例如「文忠集 · 词部第一」与栏线「|||||」属于版式非正文，需版面模型剔除；")
    print("  3. 双行夹注混淆：如「一作弄清弄影」小字夹注容易被误拼入正文，影响后续格律计算；")
    print("  4. 异体字与残损：如「髙」与「高」、「隂」与「阴」，需由大模型具备上下文归一化能力。")
    return raw_text

def step4_structured_extraction(raw_text: str, client: AzureOpenAI):
    print("\n" + "=" * 65)
    print(" 🧠 步骤 4：生成式提示提取结构化 JSON (GPT-4o)")
    print("=" * 65)

    prompt = f"""你是一位精通中国古典文献与数字人文的学者。请从以下经过 Document Intelligence 版面解析的古籍书影文本中，清洗掉版心、栏线与无关注文，精准提取核心诗词信息，输出严格合法的 JSON 对象。

输入文本：
```
{raw_text}
```

请提取并输出以下字段（必须为合法的 JSON 格式，不要 markdown 标记以外的字符）：
{{
  "title": "诗词标题（如 水调歌头）",
  "author": "作者（必须为标准名，如 苏轼）",
  "dynasty": "朝代（如 宋）",
  "form": "体裁（如 宋词）",
  "text": "正文（标点规范，正体汉字，去除版心与栏线）",
  "notes": "剔除的夹注或版心信息",
  "ocrQualityIssues": ["识别发现的异体字、残损或潜在错别字列表"]
}}
"""

    if not client:
        print("⚠️ 未配置 AZURE_OPENAI_ENDPOINT / API_KEY，展示 Mock 提取结果（离线演示安全模式）：")
        mock_result = {
            "title": "水调歌头·明月几时有",
            "author": "苏轼",
            "dynasty": "宋",
            "form": "宋词",
            "text": "明月几时有？把酒问青天。不知天上宫阙，今夕是何年。我欲乘风归去，又恐琼楼玉宇，高处不胜寒。起舞弄清影，何似在人间。转朱阁，低绮户，照无眠。不应有恨，何事长向别时圆？人有悲欢离合，月有阴晴圆缺，此事古难全。但愿人长久，千里共婵娟。",
            "notes": "剔除版心「文忠集·词部第一」、双行夹注「一作弄清弄影」",
            "ocrQualityIssues": ["古籍异体字「髙」已纠正为「高」", "古写「隂」已纠正为「阴」", "木刻缺笔字已修复"]
        }
        print(json.dumps(mock_result, ensure_ascii=False, indent=2))
        return mock_result

    print("🤖 正在调用 Azure OpenAI GPT-4o 进行结构化抽取...")
    t0 = time.time()
    resp = client.chat.completions.create(
        model=os.environ.get("AZURE_OPENAI_DEPLOYMENT", "gpt-4o"),
        temperature=0.2,
        messages=[{"role": "user", "content": prompt}]
    )
    cost_ms = (time.time() - t0) * 1000
    content = resp.choices[0].message.content.strip()
    if content.startswith("```"):
        content = content.split("\n", 1)[1].rsplit("```", 1)[0].strip()

    try:
        structured = json.loads(content)
        print(f"✅ 抽取成功 (耗时 {cost_ms:.1f}ms)：")
        print(json.dumps(structured, ensure_ascii=False, indent=2))
        return structured
    except Exception as e:
        print(f"⚠️ 解析 JSON 失败: {e}\n原文: {content}")
        return None

def step5_ingest_into_ai_search(doc_data: dict, client: AzureOpenAI):
    print("\n" + "=" * 65)
    print(" 🔗 步骤 5：结果接入知识库，闭合回 Demo 1")
    print("=" * 65)

    search_endpoint = os.environ.get("AZURE_SEARCH_ENDPOINT")
    search_key = os.environ.get("AZURE_SEARCH_API_KEY")
    index_name = os.environ.get("AZURE_SEARCH_INDEX_NAME", "poetry-corpus")

    print(f"🎯 目标知识库：Azure AI Search 索引 [{index_name}]")
    print("💡 讲解重点：'抽取、检索、问答是一条链路——这里入库的正是第一天 Demo 1 问答用的同一个索引！'")

    if not client or not search_endpoint or not search_key:
        print("\n⚠️ 未配置 AI Search / OpenAI 凭据，打印拟入库的 Document 结构（离线演示安全模式）：")
        print(f"  - Document ID: doc-ancient-book-{int(time.time())}")
        print(f"  - Title: {doc_data.get('title')}")
        print(f"  - Author: {doc_data.get('author')}")
        print(f"  - Vector: text-embedding-3-small (1536 维)")
        print("  - Status: Ready to ingest into index 'poetry-corpus'")
        return

    from azure.core.credentials import AzureKeyCredential
    from azure.search.documents import SearchClient

    embed_model = os.environ.get("AZURE_EMBEDDING_DEPLOYMENT", "text-embedding-3-small")
    print(f"📐 正在为诗文计算 1536 维向量 (模型: {embed_model})...")
    
    text_to_embed = f"{doc_data['title']} {doc_data['author']} {doc_data['text']}"
    emb_resp = client.embeddings.create(input=[text_to_embed], model=embed_model)
    embedding = emb_resp.data[0].embedding

    search_client = SearchClient(
        endpoint=search_endpoint,
        index_name=index_name,
        credential=AzureKeyCredential(search_key)
    )

    doc_id = f"ancient-{int(time.time())}"
    doc_payload = {
        "id": doc_id,
        "title": doc_data.get("title", ""),
        "author": doc_data.get("author", ""),
        "dynasty": doc_data.get("dynasty", "宋"),
        "source": "古籍书影版面理解",
        "text": doc_data.get("text", ""),
        "embedding": embedding,
    }

    print(f"📤 正在将结构化文档上传至 AI Search (ID: {doc_id})...")
    result = search_client.upload_documents(documents=[doc_payload])
    print(f"🎉 入库完成！成功状态: {result[0].succeeded}")
    print(f"\n🔄 验证闭环：回到 Demo 1 问答界面，提问「苏轼在中秋之夜写过哪首表达人长久愿望的词？」，")
    print(f"   AI Search 即刻命中此条古籍新文档并精准作答！")

def main():
    parser = argparse.ArgumentParser(description="Demo 5 古籍书影理解与知识库入库闭环管线")
    parser.add_argument("--sample", default=str(Path(__file__).parent / "sample_ancient_book.txt"))
    args = parser.parse_args()

    sample_path = Path(args.sample)
    client = get_azure_openai_client()

    raw_text = step3_layout_analysis(sample_path)
    structured = step4_structured_extraction(raw_text, client)
    if structured:
        step5_ingest_into_ai_search(structured, client)

    print("\n" + "=" * 65)
    print(" ✅ Demo 5 多模态与文档理解管线执行完毕")
    print("=" * 65)

if __name__ == "__main__":
    main()
