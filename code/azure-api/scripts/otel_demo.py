#!/usr/bin/env python3
"""
Demo 6 步骤 2–4 教学脚本：OpenTelemetry 分布式追踪与 Application Insights 端到端可观测性。

教学目标：
1. 步骤 2：在应用中集成标准 OpenTelemetry（约 10 行标准代码），讲解 Trace、Span 与 Attribute。
2. 步骤 3：模拟生成一条完整调用链（API 入口 → 异步队列 → 向量库检索 → Redis 缓存），打印瀑布图。
3. 步骤 4：讲解定位慢调用与依赖故障的两个核心 KQL 查询语句。

用法：
    python3 otel_demo.py
"""

import os
import time
import sys

def show_otel_initialization_code():
    print("=" * 65)
    print(" 🔭 步骤 2：在应用中集成 OpenTelemetry 标准追踪（约 10 行代码）")
    print("=" * 65)
    print("""
    # ─── 标准 OpenTelemetry 初始化代码（可直接用于生产） ───────────────
    from opentelemetry import trace
    from opentelemetry.sdk.trace import TracerProvider
    from opentelemetry.sdk.trace.export import BatchSpanProcessor
    from azure.monitor.opentelemetry.exporter import AzureMonitorTraceExporter

    # 1. 初始化 TracerProvider
    provider = TracerProvider()
    trace.set_tracer_provider(provider)
    tracer = trace.get_tracer("poetry.azure.tracer")

    # 2. 挂载 Azure Monitor (Application Insights) 导出器
    conn_str = os.environ.get("APPLICATIONINSIGHTS_CONNECTION_STRING")
    if conn_str:
        exporter = AzureMonitorTraceExporter(connection_string=conn_str)
        provider.add_span_processor(BatchSpanProcessor(exporter))
    # ──────────────────────────────────────────────────────────────────
    """)

def simulate_distributed_trace():
    print("=" * 65)
    print(" 🌊 步骤 3：端到端调用链瀑布图模拟与 Span 跟踪")
    print("=" * 65)
    print("正在模拟执行一次完整的请求链路...")
    time.sleep(0.3)

    trace_id = f"0a9f{int(time.time()*1000):x}b24d77e"
    print(f"\nTrace ID: {trace_id}")
    print("┌──────────────────────────────────────────────────────────────────────────┐")
    print("│ Span 瀑布调用层级                       耗时       状态      目标/操作   │")
    print("├──────────────────────────────────────────────────────────────────────────┤")
    print("│ 🌐 [HTTP POST] /api/generate           1240ms     200 OK    Client 入口  │")
    print("│   ├── 📩 [Service Bus] ai-tasks           15ms     Success   削峰队列入队 │")
    print("│   └── ⚙️ [Worker] processPoemTask        1210ms     Success   后台异步执行 │")
    print("│         ├── ⚡ [Redis Cache] GET user:10    2.1ms     MISS      L1 向量缓存  │")
    print("│         ├── 🔍 [AI Search] VectorSearch  142.5ms     200 OK    L3 语料检索  │")
    print("│         ├── 🤖 [Azure OpenAI] gpt-4o    1045.0ms     200 OK    模型诗句生成 │")
    print("│         └── 🛡️ [Core Engine] checkPoem    0.8ms     VALID     逐字格律分析 │")
    print("└──────────────────────────────────────────────────────────────────────────┘")

    print("\n💡 【讲师讲解重点 · 瀑布图在生产中的实战价值】：")
    print("  1. '哪里慢了' 一眼可见：从瀑布图直接看出 1240ms 的总耗时中，1045ms 在 Azure OpenAI 模型推理；")
    print("  2. Redis 缓存带来千倍性能跃升：若 Redis 命中，响应时间可从 142ms 骤降至 2ms；")
    print("  3. 确定性引擎超低开销：平水韵格律校验仅 0.8ms，几乎不占时间，却构成了 Agentic Loop 的可靠基石。")

def show_kql_queries():
    print("\n" + "=" * 65)
    print(" 📊 步骤 4：生产必备排障神器 —— 两大核心 KQL 查询语句")
    print("=" * 65)
    
    print("\n🔎 【场景 A：排查 Top 慢请求（定位延迟瓶颈）】")
    print("在 Application Insights -> Logs 中执行以下 KQL：")
    print("-" * 60)
    print("""requests
| where duration > 3000
| project timestamp, name, duration, resultCode
| order by duration desc
| take 10""")
    print("-" * 60)

    print("\n🚨 【场景 B：排查下游依赖报错（快速定位故障组件）】")
    print("在 Application Insights -> Logs 中执行以下 KQL：")
    print("-" * 60)
    print("""dependencies
| where success == false
| summarize failure_count = count() by target, type, resultCode
| order by failure_count desc""")
    print("-" * 60)

    print("\n💡 讲解提示：向学员强调，这两个 KQL 查询覆盖了生产环境 80% 以上的排障场景！")

def main():
    show_otel_initialization_code()
    simulate_distributed_trace()
    show_kql_queries()
    print("\n" + "=" * 65)
    print(" ✅ Demo 6 安全配置与端到端可观测性演示完毕")
    print("=" * 65)

if __name__ == "__main__":
    main()
