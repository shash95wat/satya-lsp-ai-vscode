'use strict';
// A consistent file name for logging
const FILE_NAME = 'htmlUtils.js';

/**
 * Sanitizes a string to be safely displayed as HTML content.
 * @param {string} str The input string.
 * @returns {string} The sanitized string.
 */
function sanitizeHTML(str) {
  if (!str || typeof str !== 'string') return '';
  
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Escapes a string to be safely used within a JavaScript string literal.
 * @param {string} str The input string.
 * @returns {string} The escaped string.
 */
function escapeJSString(str) {
  if (!str || typeof str !== 'string') return '';
  
  return str
    .replace(/\\/g, '\\\\')
    .replace(/'/g, "\\'")
    .replace(/"/g, '\\"');
}

/**
 * Enhanced parser that handles the specific LLM response format from your logs
 * @param {string | object} rawResponse The raw response from the LLM.
 * @returns {{explanation: string, fixedCode: string, violationDetails: string}}
 */
function parseAIResponse(rawResponse) {
  const logPrefix = `[${FILE_NAME}] -> parseAIResponse():`;
  
  // If it's already structured, just sanitize
  if (typeof rawResponse === 'object' && rawResponse !== null) {
    console.log(`${logPrefix} 📦 Already structured object. Keys:`, Object.keys(rawResponse));
    return {
      explanation: sanitizeHTML(rawResponse.explanation || ''),
      fixedCode: rawResponse.fixedCode || '',
      violationDetails: sanitizeHTML(rawResponse.violationDetails || 'AI-generated response.')
    };
  }

  // Handle string responses (the main issue)
  if (typeof rawResponse !== 'string') {
    console.error(`${logPrefix} ❌ Expected string or object, got:`, typeof rawResponse);
    return {
      explanation: 'Error: Invalid response format.',
      fixedCode: '',
      violationDetails: ''
    };
  }

  console.log(`${logPrefix} 📄 Processing string response. Length: ${rawResponse.length}`);
  console.log(`${logPrefix} 🔍 Response preview:`, rawResponse.substring(0, 200) + '...');

  let explanation = '';
  let fixedCode = '';
  let violationDetails = 'AI-generated fix and explanation.';

  // STEP 1: Look for the "**2. Fixed Code:**" section (specific to your LLM format)
  const fixedCodeSectionRegex = /\*\*2\.\s*Fixed Code:\*\*(.*?)(?=\*\*|$|\n{2,})/is;
  const fixedCodeSectionMatch = rawResponse.match(fixedCodeSectionRegex);
  
  if (fixedCodeSectionMatch) {
    console.log(`${logPrefix} 🎯 Found "Fixed Code" section at index:`, fixedCodeSectionMatch.index);
    const fixedCodeSection = fixedCodeSectionMatch[1].trim();
    
    // STEP 2: Extract code block from the fixed code section
    const codeBlockRegex = /```(?:[a-zA-Z0-9]+)?\s*([\s\S]*?)\s*```/i;
    const codeMatch = fixedCodeSection.match(codeBlockRegex);
    
    if (codeMatch && codeMatch[1]) {
      fixedCode = codeMatch[1].trim();
      console.log(`${logPrefix} ✅ Extracted fixed code. Length: ${fixedCode.length}`);
      console.log(`${logPrefix} 💻 Code preview:`, fixedCode.substring(0, 100) + '...');
    } else {
      // Fallback: treat the entire fixed code section as code
      fixedCode = fixedCodeSection.replace(/^\s*```\s*/gm, '').trim();
      console.log(`${logPrefix} ⚠️ No triple-backtick block found, using entire section as code. Length: ${fixedCode.length}`);
    }
  }

  // STEP 3: If no fixed code section found, look for any code blocks in the entire response
  if (!fixedCode) {
    console.log(`${logPrefix} 🔍 No fixed code section found, searching for any code blocks...`);
    const anyCodeBlockRegex = /```(?:[a-zA-Z0-9]+)?\s*([\s\S]*?)\s*```|`{1,2}([\s\S]*?)\`{1,2}/gi;
    let match;
    let lastCodeBlock = '';
    
    while ((match = anyCodeBlockRegex.exec(rawResponse)) !== null) {
      const codeContent = (match[1] || match[2] || '').trim();
      if (codeContent) {
        lastCodeBlock = codeContent;
        console.log(`${logPrefix} 🔍 Found code block: "${codeContent.substring(0, 50)}..."`);
      }
    }
    
    if (lastCodeBlock) {
      fixedCode = lastCodeBlock;
      console.log(`${logPrefix} ✅ Using last found code block. Length: ${fixedCode.length}`);
    }
  }

  // STEP 4: Extract explanation (everything before the fixed code section or entire text if no code)
  if (fixedCode) {
    // Find where the fixed code section starts
    const fixedCodeStartIndex = rawResponse.search(/\*\*2\.\s*Fixed Code:\*\*/i);
    if (fixedCodeStartIndex > -1) {
      explanation = rawResponse.substring(0, fixedCodeStartIndex).trim();
    } else {
      // Fallback: everything before the first code block
      const firstCodeIndex = rawResponse.search(/```/);
      explanation = firstCodeIndex > -1 ? rawResponse.substring(0, firstCodeIndex).trim() : rawResponse.trim();
    }
  } else {
    explanation = rawResponse.trim();
  }

  // STEP 5: Clean up the explanation
  explanation = explanation
    // Remove section headers
    .replace(/\*\*1\.\s*Explanation:\*\*/gi, '')
    .replace(/\*\*Explanation:\*\*/gi, '')
    .replace(/### Explanation/gi, '')
    // Remove follow-up questions
    .replace(/To help me refine this further, could you provide:/i, '')
    .replace(/Are there any other accessibility concerns you're aware of\?/i, '')
    .replace(/\*   .*/g, '') // Remove bullet points
    // Clean up formatting
    .replace(/`{1,3}/g, '') // Remove stray backticks
    .replace(/\n{3,}/g, '\n\n') // Normalize newlines
    .replace(/^\s*-\s*/gm, '') // Remove leading bullet points
    .trim();

  console.log(`${logPrefix} 📝 Final explanation length: ${explanation.length}`);
  console.log(`${logPrefix} 🎉 Parsing complete - Explanation: ${explanation.length}, Code: ${fixedCode.length}`);

  return {
    explanation: sanitizeHTML(explanation),
    fixedCode: fixedCode, // Keep raw code intact
    violationDetails: sanitizeHTML(violationDetails)
  };
}

/**
 * Returns an emoji icon based on the accessibility impact level.
 * @param {string} impact The impact level.
 * @returns {string} An emoji character.
 */
function getImpactIcon(impact) {
  const impactMap = {
    'critical': '🔴',
    'serious': '🟠',
    'moderate': '🟡',
    'minor': '🟢',
    'low': '🟢',
    'info': '🔵'
  };
  return impactMap[impact.toLowerCase()] || '⚪';
}

module.exports = {
  sanitizeHTML,
  escapeJSString,
  parseAIResponse,
  getImpactIcon
};