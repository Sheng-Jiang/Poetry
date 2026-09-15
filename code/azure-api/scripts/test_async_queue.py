#!/usr/bin/env python3
"""
Demo 3 步骤 5 演练脚本：快速并发发送 5 个请求，展示 Service Bus 异步队列削峰填谷效果。

用法：
    python3 test_async_queue.py [--endpoint http://localhost:8080]

讲解亮点：
1. 客户端耗时：5 个请求全部在百毫秒内返回 202 Accepted，用户无需等待数秒的模型生成。
2. 削峰填谷：流量高峰被 Service Bus 队列吸收，后台 Worker 按照受控并发平滑处理。
3. 容错重试：如果某次生成出律，后台 Worker 自动进行 Agentic 修正，不影响前端连接。
"""

import sys
import time
import argparse
import requests
from concurrent.futures import ThreadPoolExecutor, as_completed

PROMPTS = [
    ("李白", "写一首关于盛唐长安明月的七言绝句", "七言绝句"),
    ("苏轼", "写一首关于西湖雨后初晴的五言绝句", "五言绝句"),
    ("李清照", "写一首关于秋夜梧桐细雨的五言绝句", "五言绝句"),
    ("白居易", "写一首关于浔阳江头琵琶声的七言绝句", "七言绝句"),
    ("王维", "写一首关于空山新雨明月松间的五言律诗", "五言律诗"),
]

def submit_task(endpoint: str, poet: str, prompt: str, form: str, index: int):
    url = f"{endpoint.rstrip('/')}/api/task-submit"
    t0 = time.time()
    try:
        resp = requests.post(
            url,
            json={"prompt": prompt, "poet": poet, "form": form},
            timeout=10,
        )
        elapsed = (time.time() - t0) * 1000
        return {
            "index": index,
            "poet": poet,
            "status_code": resp.status_code,
            "elapsed_ms": elapsed,
            "data": resp.json() if resp.status_code == 202 else resp.text,
        }
    except Exception as e:
        return {
            "index": index,
            "poet": poet,
            "status_code": 0,
            "elapsed_ms": (time.time() - t0) * 1000,
            "error": str(e),
        }

def poll_task_status(endpoint: str, task_id: str, timeout_sec: int = 40):
    url = f"{endpoint.rstrip('/')}/api/task-status?id={task_id}"
    deadline = time.time() + timeout_sec
    while time.time() < deadline:
        try:
            resp = requests.get(url, timeout=5)
            if resp.status_code == 200:
                data = resp.json()
                status = data.get("status")
                if status in ("completed", "failed"):
                    return data
        except Exception:
            pass
        time.sleep(1.5)
    return {"status": "timeout"}

def main():
    parser = argparse.ArgumentParser(description="Demo 3 异步队列并发压测脚本")
    parser.add_argument("--endpoint", default="http://localhost:8080", help="API 基础 URL")
    args = parser.parse_args()

    endpoint = args.endpoint.rstrip('/')
    print("=" * 65)
    print(" 🎬 Demo 3 步骤 5：Service Bus 异步队列削峰填谷效果演示")
    print(f" 目标端点: {endpoint}")
    print("=" * 65)

    print("\n[阶段 1] 🚀 快速并发发送 5 个作诗生成任务...")
    start_all = time.time()
    task_ids = []

    with ThreadPoolExecutor(max_workers=5) as executor:
        futures = [
            executor.submit(submit_task, endpoint, poet, prompt, form, i + 1)
            for i, (poet, prompt, form) in enumerate(PROMPTS)
        ]

        for future in as_completed(futures):
            res = future.result()
            idx = res["index"]
            poet = res["poet"]
            code = res["status_code"]
            ms = res["elapsed_ms"]
            data = res.get("data", {})
            if code == 202:
                tid = data.get("taskId")
                task_ids.append((idx, poet, tid))
                mode = data.get("mode", "service-bus")
                print(f"  ✅ [请求 #{idx}] 诗人: {poet:<4} | HTTP 202 Accepted | 耗时: {ms:6.1f}ms | 任务ID: {tid} ({mode})")
            else:
                print(f"  ❌ [请求 #{idx}] 诗人: {poet:<4} | 状态码: {code} | 错误: {res.get('error', data)}")

    total_submission_ms = (time.time() - start_all) * 1000
    print(f"\n⚡ 5 个任务全部入队完成！客户端总等待时间仅 {total_submission_ms:.1f}ms！")
    print("💡 讲解点：若使用同步 HTTP 阻塞调用，5 个大模型请求需排队等待 15~30 秒，极易触发超时；")
    print("          而通过 Service Bus 异步解耦，所有请求均在几十毫秒内完成响应，流量峰值被队列吸收。")

    if not task_ids:
        print("\n未获取到有效任务 ID，终止状态轮询。")
        sys.exit(1)

    print("\n[阶段 2] ⏳ 模拟客户端轮询后台 Worker 处理状态 (查看格律校验与生成结果)...")
    for idx, poet, tid in sorted(task_ids, key=lambda x: x[0]):
        print(f"\n--- 正在跟踪 [请求 #{idx}] {poet} (任务: {tid}) ---")
        result = poll_task_status(endpoint, tid, timeout_sec=25)
        status = result.get("status")
        if status == "completed":
            print(f"  🎉 状态: 已完成 (耗时约 {result.get('completedAt', '')})")
            print(f"  📜 生成诗作:\n{result.get('poem')}")
            rounds = result.get("rounds", 1)
            is_valid = result.get("isFullyValid", False)
            print(f"  🔍 格律引擎判定: {'✅ 100% 符合平水韵格律' if is_valid else '⚠️ 存在出律'}")
            print(f"  🔄 Agentic Loop 轮数: {rounds} 轮")
        elif status == "failed":
            print(f"  ⚠️ 处理结果: {result.get('error')}")
        else:
            print(f"  ⏳ 当前状态: {status} (仍在后台排队或计算中)")

    print("\n" + "=" * 65)
    print(" ✅ 演示结束：可在 Azure Portal 中查看 Service Bus 仪表盘与 Functions 日志")
    print("=" * 65)

if __name__ == "__main__":
    main()
