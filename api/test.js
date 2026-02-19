const axios = require('axios');

let config = {
  verifyToken: process.env.FB_VERIFY_TOKEN || '',
  pageAccessToken: process.env.FB_PAGE_ACCESS_TOKEN || '',
  openrouterKey: process.env.OPENROUTER_API_KEY || '',
  aiModel: process.env.AI_MODEL || 'openai/gpt-5.2'
};

let knowledgeFiles = [
  {
    name: 'company-info',
    content: `# Company Information\n\n## About Us\nWe are a tech startup focused on AI-powered solutions for businesses.\n\n## Contact\n- Email: support@ramilflaviano.art\n- Phone: +63 912 345 6789\n- Address: Manila, Philippines\n\n## Business Hours\n- Monday to Friday: 9:00 AM - 6:00 PM\n- Saturday: 10:00 AM - 2:00 PM\n- Sunday: Closed`
  }
];

function searchKnowledge(query) {
  const relevant = [];
  for (const file of knowledgeFiles) {
    const lowerContent = file.content.toLowerCase();
    const lowerQuery = query.toLowerCase();
    if (lowerContent.includes(lowerQuery) || 
        lowerQuery.split(' ').some(word => word.length > 3 && lowerContent.includes(word))) {
      relevant.push(file.content);
    }
  }
  return relevant.join('\n\n---\n\n');
}

async function generateAIResponse(userMessage, kbContext) {
  if (!config.openrouterKey) {
    return { error: 'OpenRouter API key not configured - add in Vercel project settings' };
  }
  
  const systemPrompt = `You are a helpful customer support bot for a Facebook Page. 
${kbContext ? `Use the following knowledge base to answer questions:\n\n${kbContext}\n\n` : ''}
Guidelines:
- Be friendly and helpful
- Keep responses concise
- If you don't know something, say you'll get back to the user
- Don't make up information
- Always be polite and professional`;

  try {
    const response = await axios.post(
      'https://openrouter.ai/api/v1/chat/completions',
      {
        model: config.aiModel || 'openai/gpt-5.2',
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userMessage }
        ],
        max_tokens: 500
      },
      {
        headers: {
          'Authorization': `Bearer ${config.openrouterKey}`,
          'Content-Type': 'application/json',
          'HTTP-Referer': 'https://fb-bot.vercel.app',
          'X-Title': 'FB Auto-Reply Bot'
        },
        timeout: 30000
      }
    );
    
    return { response: response.data.choices[0]?.message?.content || 'No response generated' };
  } catch (error) {
    return { error: error.response?.data?.error?.message || error.message };
  }
}

module.exports = (req, res) => {
  const { method, body } = req;
  
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  
  if (method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (method === 'POST') {
    const { message } = body;
    if (!message) return res.status(400).json({ error: 'Message required' });
    
    const kbContext = searchKnowledge(message);
    const result = generateAIResponse(message, kbContext);
    return res.json(result);
  }

  res.status(400).json({ error: 'Invalid request' });
};
