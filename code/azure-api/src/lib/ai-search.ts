/**
 * Azure AI Search 客户端封装。
 *
 * 向量检索支持两种路径（Demo 4 核心内容）：
 * 1. 预过滤（默认）：filter + vectorSearch → 永远返回该作者的最近邻
 * 2. 后置过滤：全局向量搜索 → 应用层按 author 过滤 → 可能返回空
 *
 * 两条路径可通过 filterMode 参数当场切换，供课堂对比演示。
 */

import { SearchClient, AzureKeyCredential } from '@azure/search-documents';
import { DefaultAzureCredential } from '@azure/identity';

interface PoemDocument {
  id: string;
  text: string;
  title: string;
  author: string;
  dynasty: string;
  source: string;
  embedding: number[];
}

export interface SearchResult {
  text: string;
  title: string;
  author: string;
  dynasty: string;
  source: string;
  score?: number;
}

let clientInstance: SearchClient<PoemDocument> | null = null;

function getClient(): SearchClient<PoemDocument> {
  if (clientInstance) return clientInstance;

  const endpoint = process.env.AZURE_SEARCH_ENDPOINT;
  const indexName = process.env.AZURE_SEARCH_INDEX_NAME ?? 'poetry-corpus';
  if (!endpoint) throw new Error('AZURE_SEARCH_ENDPOINT 未配置');

  const apiKey = process.env.AZURE_SEARCH_API_KEY;
  if (apiKey) {
    clientInstance = new SearchClient<PoemDocument>(
      endpoint,
      indexName,
      new AzureKeyCredential(apiKey)
    );
  } else {
    // 托管标识
    clientInstance = new SearchClient<PoemDocument>(
      endpoint,
      indexName,
      new DefaultAzureCredential()
    );
  }

  return clientInstance;
}

/**
 * 向量检索：预过滤模式（默认）。
 *
 * AI Search 的 filter 在向量搜索之前执行（pre-filtering），
 * 因此 `filter=author eq '李白'` + 向量搜索 永远返回李白作品的最近邻。
 *
 * 对比：CloudBase 知识库没有元数据过滤 API，只能 limit:100 全局召回后在应用层过滤，
 * 导致白居易/李清照/苏轼经常返回空。这是 Demo 4 要演示的核心差异。
 */
export async function searchWithPreFilter(
  queryVector: number[],
  topK: number,
  author?: string
): Promise<SearchResult[]> {
  const client = getClient();

  const filter = author ? `author eq '${author}'` : undefined;

  const searchResults = await client.search('*', {
    vectorSearchOptions: {
      queries: [
        {
          kind: 'vector',
          vector: queryVector,
          kNearestNeighborsCount: topK,
          fields: ['embedding'],
        },
      ],
    },
    filter,
    select: ['text', 'title', 'author', 'dynasty', 'source'],
    top: topK,
  });

  const results: SearchResult[] = [];
  for await (const result of searchResults.results) {
    const doc = result.document;
    results.push({
      text: doc.text,
      title: doc.title,
      author: doc.author,
      dynasty: doc.dynasty,
      source: doc.source,
      score: result.score,
    });
  }
  return results;
}

/**
 * 向量检索：后置过滤模式。
 *
 * 全局向量搜索（不带 filter）→ 在应用层按 author 过滤。
 * 这复现了 CloudBase 知识库的行为：当目标作者在语料中占比低时，返回空。
 * Demo 4 对比两种路径时使用。
 */
export async function searchWithPostFilter(
  queryVector: number[],
  topK: number,
  author?: string
): Promise<SearchResult[]> {
  const client = getClient();

  // 全局搜索，召回 topK * 5 以提高后置过滤后还有结果的概率（但仍可能为空）
  const recallSize = author ? topK * 5 : topK;

  const searchResults = await client.search('*', {
    vectorSearchOptions: {
      queries: [
        {
          kind: 'vector',
          vector: queryVector,
          kNearestNeighborsCount: recallSize,
          fields: ['embedding'],
        },
      ],
    },
    select: ['text', 'title', 'author', 'dynasty', 'source'],
    top: recallSize,
  });

  const results: SearchResult[] = [];
  for await (const result of searchResults.results) {
    const doc = result.document;
    // 后置过滤：只保留匹配作者的结果
    if (author && doc.author !== author) continue;
    results.push({
      text: doc.text,
      title: doc.title,
      author: doc.author,
      dynasty: doc.dynasty,
      source: doc.source,
      score: result.score,
    });
    if (results.length >= topK) break;
  }
  return results;
}
