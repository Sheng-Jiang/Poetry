#!/usr/bin/env python3
"""
Demo 6 步骤 1 教学脚本：Azure Key Vault 密钥管理与托管标识 (Managed Identity) 免密架构。

教学目标：
1. 对比：代码中硬编码密钥的巨大安全风险（演示现场 grep "key =" 检查代码库）。
2. 架构：使用 DefaultAzureCredential + SecretClient 从 Key Vault 安全读取密钥。
3. 生产就绪：通过 Managed Identity 赋予云上容器/函数权限，代码与配置彻底零明文密钥！

用法：
    python3 keyvault_demo.py [--vault <keyvault-name>]
"""

import os
import sys
import argparse

def simulate_bad_practice():
    print("\n" + "=" * 65)
    print(" 🚫 反面案例：代码中硬编码明文密钥（开发反模式）")
    print("=" * 65)
    print("❌ 错误示范：")
    print('   OPENAI_KEY = "sk-proj-abc123xxxx-NEVER-DO-THIS"')
    print('   PG_CONN = "postgres://admin:Password123@db.postgres.database.azure.com/poetry"')
    print("\n🚨 危害分析：")
    print("  1. 一旦提交至 GitHub，哪怕是私有仓库，也会被泄露扫描器（Secret Scanner）捕获；")
    print("  2. 密钥无法平滑轮转（Rotation），更新必须重新修改代码并部署；")
    print("  3. 无法审计谁在什么时间调用了该密钥。\n")

def demonstrate_keyvault(vault_name: str):
    print("=" * 65)
    print(f" 🛡️ 正确架构：Azure Key Vault + 托管标识 (Managed Identity)")
    print("=" * 65)
    print(f"🎯 目标 Key Vault 实例: {vault_name}")
    print("🔑 核心实现代码（仅需 3 行）：")
    print("""
    from azure.identity import DefaultAzureCredential
    from azure.keyvault.secrets import SecretClient

    credential = DefaultAzureCredential()
    client = SecretClient(vault_url=f"https://{vault_name}.vault.azure.net", credential=credential)
    secret = client.get_secret("AZURE-OPENAI-API-KEY")
    """)

    # 尝试实际读取
    try:
        from azure.identity import DefaultAzureCredential
        from azure.keyvault.secrets import SecretClient

        vault_url = f"https://{vault_name}.vault.azure.net"
        credential = DefaultAzureCredential()
        client = SecretClient(vault_url=vault_url, credential=credential)
        
        print(f"📡 正在通过 DefaultAzureCredential 连接 Key Vault ({vault_url})...")
        secret = client.get_secret("AZURE-OPENAI-API-KEY")
        masked_val = secret.value[:4] + "*" * (len(secret.value) - 8) + secret.value[-4:] if secret.value else "***"
        print(f"🎉 成功从 Key Vault 获取密钥 [AZURE-OPENAI-API-KEY]：{masked_val}")
        print("✅ 身份验证方式：Azure Managed Identity（无密码认证）")
    except Exception as e:
        print(f"⚠️ [离线安全演示模式] 本地环境尚未绑定 Key Vault 访问权限: {e}")
        print("💡 课堂讲解要点：")
        print("  - 在本地开发时，DefaultAzureCredential 会自动读取 `az login` 登录态；")
        print("  - 在 Azure Container Apps 运行时，它会自动使用系统分配的托管标识 (System-Assigned Managed Identity)；")
        print("  - 无需任何账号密码，Azure 平台底层完成双向 mTLS 与 Token 颁发。")

def main():
    parser = argparse.ArgumentParser(description="Demo 6 Key Vault 安全免密访问演示")
    parser.add_argument("--vault", default=os.environ.get("AZURE_KEYVAULT_NAME", "kv-agent-course"), help="Key Vault 资源名称")
    args = parser.parse_args()

    simulate_bad_practice()
    demonstrate_keyvault(args.vault)

    print("\n" + "=" * 65)
    print(" ✅ 演示结束：全代码库已实现零明文密钥注入")
    print("=" * 65)

if __name__ == "__main__":
    main()
