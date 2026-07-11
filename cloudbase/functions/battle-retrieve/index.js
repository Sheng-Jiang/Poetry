/**
 * battle-retrieve — RAG retrieval relay cloud function.
 *
 * Calls the existing CloudBase knowledge base search API via HTTP POST,
 * parses chunks back into PoemReference[], and filters by author if requested.
 */

const KB_HEADING_RE = /^##\s*(.+?)\s*·\s*(.+?)(?:（|\()(.+?)(?:）|\))/;

exports.main = async (event) => {
  const { text, author, topK = 5 } = event;
  if (!text || typeof text !== 'string') {
    return { results: [] };
  }

  const envId = process.env.TCB_ENV || process.env.CBR_ENV_ID;
  const apiKey = process.env.KB_API_KEY;
  const kbName = process.env.KB_NAME;

  if (!apiKey || !kbName || !envId) {
    console.error('RAG Retrieval Configuration missing:', { hasApiKey: !!apiKey, hasKbName: !!kbName, envId });
    return { results: [] };
  }

  try {
    const res = await fetch(
      `https://${envId}.api.tcloudbasegateway.com/v1/knowledge/search`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          collectionView: kbName,
          search: {
            content: text.slice(0, 500),
            limit: topK * 3, // Request more to allow post-filtering by author
          },
        }),
        signal: AbortSignal.timeout(10000),
      }
    );

    if (!res.ok) {
      const errText = await res.text();
      console.error(`Knowledge Base search failed: HTTP ${res.status} - ${errText}`);
      return { results: [] };
    }

    const body = await res.json();
    const docs = body?.data?.documents ?? [];

    let results = docs.map((doc) => {
      const chunkText = doc?.data?.text ?? '';
      const match = chunkText.match(KB_HEADING_RE);
      
      // Extract title, author, dynasty
      const title = match?.[1]?.trim() ?? '';
      const docAuthor = match?.[2]?.trim() ?? '';
      const dynasty = match?.[3]?.trim() ?? '';
      
      // Remove heading line from chunk text
      const cleanText = chunkText.replace(/^##\s*.+\n*/, '').trim();

      return {
        text: cleanText,
        title,
        author: docAuthor,
        dynasty,
        source: doc?.documentSet?.fileTitle ?? '',
        distance: doc?.score,
      };
    }).filter((r) => r.text && r.title);

    // Filter by author if author filter is provided
    if (author && typeof author === 'string') {
      const targetAuthor = author.trim();
      results = results.filter((r) => r.author === targetAuthor);
    }

    return { results: results.slice(0, topK) };
  } catch (err) {
    console.error('RAG Retrieval failed:', err);
    return { results: [] };
  }
};
