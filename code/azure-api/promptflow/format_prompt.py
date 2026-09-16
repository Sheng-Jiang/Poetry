"""
Prompt Flow Node: 组装含 Few-shot 与 RAG 上下文的提示词
"""
from typing import List, Dict

def format_prompt(query: str, style: str, passages: List[Dict[str, str]], few_shot: bool = True) -> str:
    system_part = "你是一位精通中国古典诗词格律与《平水韵》的国学大师。"
    if few_shot:
        system_part += "\n【Few-shot 示范】\n示例输入：江雪孤舟\n示例输出：千山鸟飞绝，万径人踪灭。孤舟蓑笠翁，独钓寒江雪。"
        
    rag_part = ""
    if passages:
        rag_part = "【参考知识库检索】：\n" + "\n".join(
            [f"《{p.get('title')}》({p.get('author')})：{p.get('text')}" for p in passages]
        ) + "\n\n"
        
    return f"{system_part}\n\n{rag_part}体裁要求：{style}。\n创作意象：{query}。\n请直接输出合律诗句，不要任何额外解说："
