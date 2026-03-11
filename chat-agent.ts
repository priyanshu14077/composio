import { Composio } from '@composio/core';
import { GoogleProvider } from '@composio/google';
import { GoogleGenAI, type Part } from '@google/genai';
import * as readline from 'readline/promises';
import { stdin as input, stdout as output } from 'process';

async function main() {
    const composio = new Composio({
        provider: new GoogleProvider(),
    });
    const ai = new GoogleGenAI({ apiKey: process.env.GOOGLE_API_KEY! });

    // Create a session for your user
    const session = await composio.create("user_123");
    let tools = await session.tools();

    // Fix: Remove 'examples' field from tool definitions (causes 400 error in Google GenAI)
    function cleanTools(obj: any): any {
        if (Array.isArray(obj)) {
            return obj.map(cleanTools);
        } else if (obj !== null && typeof obj === 'object') {
            const newObj: any = {};
            for (const key in obj) {
                if (key !== 'examples') {
                    newObj[key] = cleanTools(obj[key]);
                }
            }
            return newObj;
        }
        return obj;
    }
    tools = cleanTools(tools);

    const chat = ai.chats.create({
        model: 'gemini-2.0-flash',
        config: {
            tools: [{ functionDeclarations: tools }],
        },
    });

    const rl = readline.createInterface({ input, output });

    console.log("🚀 Composio Chatbot Started (Interactive Mode)");
    console.log("Type your message and press Enter. Type 'exit' to quit.\n");

    while (true) {
        const userPrompt = await rl.question('👤 You: ');
        if (userPrompt.toLowerCase() === 'exit' || userPrompt.toLowerCase() === 'quit') {
            break;
        }

        let response = await chat.sendMessage({
            message: userPrompt,
        });

        // Agentic loop — keep executing tool calls until the model responds with text
        while (response.functionCalls && response.functionCalls.length > 0) {
            const parts: Part[] = [];
            for (const fc of response.functionCalls) {
                console.log(`\n🤖 AI wants to use tool: ${fc.name}`);
                console.log(`📄 Args: ${JSON.stringify(fc.args, null, 2)}`);

                const answer = await rl.question('✅ Allow this action? (y/N): ');

                if (answer.toLowerCase() === 'y' || answer.toLowerCase() === 'yes') {
                    console.log("⏳ Executing...");
                    try {
                        const result = await composio.provider.executeToolCall("user_123", {
                            name: fc.name || '',
                            args: (fc.args || {}) as Record<string, unknown>,
                        });
                        parts.push({
                            functionResponse: {
                                id: fc.id,
                                name: fc.name,
                                response: JSON.parse(result),
                            },
                        });
                    } catch (error) {
                        console.error("❌ Execution error:", error);
                        parts.push({
                            functionResponse: {
                                id: fc.id,
                                name: fc.name,
                                response: { error: (error as Error).message },
                            },
                        });
                    }
                } else {
                    console.log("🚫 Action rejected.");
                    parts.push({
                        functionResponse: {
                            id: fc.id,
                            name: fc.name,
                            response: { error: "User rejected this action." },
                        },
                    });
                }
            }
            response = await chat.sendMessage({ message: parts });
        }

        console.log(`\n🤖 AI: ${response.text}\n`);
    }

    rl.close();
}

main().catch(console.error);
