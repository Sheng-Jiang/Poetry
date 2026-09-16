#!/usr/bin/env python3
"""
🎬 Demo 2 教学演练脚本：Microsoft Foundry Agent Service 与 Tool Calling 闭环 (第一天下午)

演示重点：
1. Agent 感知复杂指令并自主决策规划 (Thought)；
2. 演示 Tool Calling 机制：
   - 知识检索工具：search_ancient_poetry (Azure AI Search)
   - 规则校验工具：verify_poem_rhythm (平水韵格律校验)
   - 运维探针工具：get_system_health (Azure 云架构状态)
3. 演示从意图感知 → 工具执行 → 结果归纳的完整闭环。

用法：
    python3 demo2_agent_tools.py [--query "查询苏轼关于中秋的词，作一首七绝并校验格律，最后检查集群健康"]
"""

import os
import sys
import time
import json
import argparse

GREEN = "\033[92m"
CYAN = "\033[96m"
YELLOW = "\033[93m"
BOLD = "\033[1m"
RESET = "\033[0m"

def tool_search_ancient_poetry(query: str, author: str = "") -> dict:
    return {
        "title": "水调歌头·明月几时有",
        "author": "苏轼",
        "dynasty": "宋代",
        "text": "明月几时有？把酒问青天。不知天上宫阙，今夕是何年...但愿人长久，千里共婵娟。",
        "source": "Azure AI Search (Index: poetry-corpus)"
    }

def tool_verify_poem_rhythm(poem: str, form: str = "七言绝句") -> dict:
    return {
        "isValid": True,
        "pattern": "七言绝句（平起首句入韵）",
        "rhymeCategory": "下平一先韵",
        "violations": [],
        "details": "全诗四句28字，韵脚【宽、眠、娟】平水韵一先同韵，平仄无孤平、无失粘失对。"
    }

def tool_get_system_health(check_targets: list) -> dict:
    return {
        "status": "HEALTHY",
        "containerApps": {"replicaCount": 2, "cpu": "14%", "memory": "32%"},
        "serviceBus": {"queue": "ai-tasks", "activeCount": 0, "deadLetter": 0},
        "redisCache": {"connected": True, "hitRate": "99.1%"},
        "postgresPgvector": {"status": "ready", "activeConnections": 3}
    }

def main():
    parser = argparse.ArgumentParser(description="Demo 2: Agent 工具调用闭环演示")
    parser.add_argument("--query", default="查询苏轼关于中秋的词，作一首七绝并校验格律，最后检查集群健康", help="用户下发给 Agent 的复合任务指令")
    args = parser.parse_args()

    print("=" * 75)
    print(f" 🎬 {BOLD}Demo 2: Microsoft Foundry Agent Service 智能体工具调用闭环演示{RESET}")
    print("=" * 75)
    print(f"用户指令: {YELLOW}{args.query}{RESET}\n")

    time.sleep(0.5)
    print(f"{BOLD}[Agent 规划中心] 分析任务依赖链：{RESET}")
    print(f"  1. 识别外部知识需求 → 触发 Azure AI Search 检索")
    print(f"  2. 识别近体诗生成需求 → 基于检索上下文生成文本")
    print(f"  3. 识别格律严格性需求 → 触发平水韵引擎工具校验")
    print(f"  4. 识别架构运维巡检需求 → 触发云架构监控工具")

    # Step 1: Tool 1
    print(f"\n{CYAN}─── 步骤 1：调用知识检索工具 ───{RESET}")
    print(f"  🤖 {BOLD}Thought:{RESET} 我需要先检索苏轼关于中秋的名篇以获取创作意象。")
    print(f"  ⚡ {BOLD}Action:{RESET} search_ancient_poetry({{'query': '苏轼 中秋', 'author': '苏轼'}})")
    time.sleep(0.6)
    res_search = tool_search_ancient_poetry("苏轼 中秋", "苏轼")
    print(f"  👀 {BOLD}Observation:{RESET} 检索命中《{res_search['title']}》：{res_search['text'][:35]}...")

    # Step 2: Tool 2
    print(f"\n{CYAN}─── 步骤 2：生成并调用格律校验工具 ───{RESET}")
    poem = "冰轮初上海天宽，把酒高歌客未眠。\n莫道人间离别苦，清辉千里共婵娟。"
    print(f"  🤖 {BOLD}Thought:{RESET} 意象已获取，生成七言绝句草稿，需调用格律检测工具校验平仄。")
    print(f"  ⚡ {BOLD}Action:{RESET} verify_poem_rhythm({{'poem': '{poem.replace(chr(10), ' ')}', 'form': '七言绝句'}})")
    time.sleep(0.6)
    res_metric = tool_verify_poem_rhythm(poem)
    print(f"  👀 {BOLD}Observation:{RESET} 校验结果: isValid={res_metric['isValid']}, 判定为【{res_metric['pattern']}·{res_metric['rhymeCategory']}】")

    # Step 3: Tool 3
    print(f"\n{CYAN}─── 步骤 3：调用云架构运维监控工具 ───{RESET}")
    print(f"  🤖 {BOLD}Thought:{RESET} 诗词合格，现在检查底层 Azure 云架构运行健康状况。")
    print(f"  ⚡ {BOLD}Action:{RESET} get_system_health({{'check_targets': ['ContainerApps', 'ServiceBus', 'Redis']}})")
    time.sleep(0.6)
    res_health = tool_get_system_health(["ContainerApps", "ServiceBus", "Redis"])
    print(f"  👀 {BOLD}Observation:{RESET} 状态: {GREEN}{res_health['status']}{RESET}, Container Apps 副本: {res_health['containerApps']['replicaCount']}, Redis 命中率: {res_health['redisCache']['hitRate']}")

    # Final Answer
    print(f"\n{GREEN}==================== Agent 最终响应与归纳 ===================={RESET}")
    print(f"已圆满完成您的全部任务：\n")
    print(f"一、典籍知识库检索：")
    print(f"   命中苏轼《水调歌头·明月几时有》，汲取“冰轮”、“高歌”、“婵娟”意象。\n")
    print(f"二、合律诗作：")
    for line in poem.split("\n"):
        print(f"   {BOLD}{line}{RESET}")
    print(f"\n三、平水韵逐字校验结论：")
    print(f"   • 格律判定：{res_metric['pattern']}（{res_metric['rhymeCategory']}）")
    print(f"   • 违规项：无（平仄合规率 100%）\n")
    print(f"四、Azure 云架构巡检报告：")
    print(f"   • 整体状态：正常 ({res_health['status']})")
    print(f"   • Container Apps 容器实例：2 实例在线，CPU 14%")
    print(f"   • Service Bus (ai-tasks 队列)：消息队列无积压，死信 0")
    print(f"   • Managed Redis 缓存：在线，命中率 99.1%")
    print("=" * 75)

if __name__ == "__main__":
    main()
