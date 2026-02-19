const axios = require('axios');

// In-memory storage (resets on Vercel cold start)
// For production, use a database like Supabase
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

const messageLog = [];

function logMessage(type, data) {
  const entry = { timestamp: new Date().toISOString(), type, data };
  messageLog.unshift(entry);
  if (messageLog.length > 50) messageLog.pop();
}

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
    return { error: 'OpenRouter API key not configured' };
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
    console.error('AI Error:', error.response?.data || error.message);
    return { error: error.response?.data?.error?.message || error.message };
  }
}

async function sendAutoReply(senderId, replyText) {
  if (!config.pageAccessToken) {
    logMessage('ERROR', { msg: 'PAGE_ACCESS_TOKEN not configured' });
    return;
  }

  try {
    await axios.post(
      'https://graph.facebook.com/v18.0/me/messages',
      {
        recipient: { id: senderId },
        message: { text: replyText }
      },
      {
        params: { access_token: config.pageAccessToken },
        headers: { 'Content-Type': 'application/json' }
      }
    );
    logMessage('SENT', { senderId, reply: replyText });
  } catch (error) {
    logMessage('ERROR', { msg: error.response?.data || error.message });
  }
}

module.exports = (req, res) => {
  const { method, query, body } = req;
  
  // CORS headers
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Hub-Signature-256');
  
  if (method === 'OPTIONS') {
    return res.status(200).end();
  }

  // Health check
  if (method === 'GET' && !query['hub.mode']) {
    return res.json({ status: 'ok', service: 'FB Auto-Reply Bot Vercel' });
  }

  // Facebook Webhook Verification
  if (method === 'GET') {
    const mode = query['hub.mode'];
    const token = query['hub.verify_token'];
    const challenge = query['hub.challenge'];

    logMessage('VERIFY', { mode, tokenMatch: token === config.verifyToken });

    if (mode === 'subscribe' && token === config.verifyToken) {
      return res.status(200).send(challenge);
    } else {
      return res.sendStatus(403);
    }
  }

  // Facebook Webhook POST
  if (method === 'POST' && body.object === 'page') {
    logMessage('RECEIVED', body);
    
    // Must respond within 20 seconds
    res.status(200).send('OK');

    // Process messages
    for (const entry of body.entry || []) {
      for (const messaging of entry.messaging || []) {
        const senderId = messaging.sender.id;
        const message = messaging.message;
        
        if (message && message.text) {
          const userText = message.text;
          logMessage('MESSAGE', { senderId, text: userText });
          
          // Generate AI response
          (async () => {
            const kbContext = searchKnowledge(userText);
            const aiResult = await generateAIResponse(userText, kbContext);
            
            if (aiResult.response) {
              await sendAutoReply(senderId, aiResult.response);
            } else if (aiResult.error) {
              await sendAutoReply(senderId, "Thanks for your message! We'll get back to you soon. 😊");
              logMessage('ERROR', { msg: aiResult.error });
            }
          })();
        }
      }
    }
    
    return;
  }

  res.status(400).json({ error: 'Invalid request' });
};
