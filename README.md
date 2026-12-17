# Schedule Agent Demo

Requires Node.js 24 or later.

1. Copy `llm.config.example.json` to `llm.config.json`. Set `endpoint` to your provider's HTTPS chat completions URL and `model` to a model that supports tool calling.
2. From the project directory, set your API key and start the app:

   ```sh
   export LLM_API_KEY='your-api-key'
   npm start
   ```

3. Open [http://127.0.0.1:3000](http://127.0.0.1:3000) in your browser.
