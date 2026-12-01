export const SNIPPET_LANGUAGES = [
  { value: 'delphi', label: 'Delphi (REST Client)', monaco: 'pascal' },
  { value: 'curl', label: 'cURL', monaco: 'shell' },
  { value: 'fetch', label: 'Fetch (JS)', monaco: 'javascript' },
  { value: 'axios', label: 'Axios (JS)', monaco: 'javascript' },
  { value: 'python', label: 'Python (Requests)', monaco: 'python' },
  { value: 'java', label: 'Java (HttpClient)', monaco: 'java' },
  { value: 'php', label: 'PHP (cURL)', monaco: 'php' },
  { value: 'csharp', label: 'C# (HttpClient)', monaco: 'csharp' }
] as const;

export type SnippetLanguage = (typeof SNIPPET_LANGUAGES)[number]['value'];

interface SnippetInput {
  url: string;
  method: string;
  body: string;
  apiKey?: string | null;
}

/** Código de exemplo para chamar o mock na linguagem escolhida. */
export function generateSnippet(language: SnippetLanguage, { url, method, body, apiKey }: SnippetInput): string {
  switch (language) {
    case 'curl':
      return `curl ${method === 'GET' ? '' : `-X ${method} `}"${url}"${apiKey ? ` \\\n     -H "X-Api-Key: ${apiKey}"` : ''}${body ? ` \\\n     -H "Content-Type: application/json" \\\n     -d '${body}'` : ''}`;

    case 'fetch':
      return `fetch("${url}", {\n  method: "${method}",\n  headers: { "Content-Type": "application/json"${apiKey ? `, "X-Api-Key": "${apiKey}"` : ''} }${body ? `,\n  body: JSON.stringify(${body})` : ''}\n})\n.then(response => response.json())\n.then(console.log);`;

    case 'axios':
      return `axios({\n  method: '${method.toLowerCase()}',\n  url: '${url}',\n  headers: { 'Content-Type': 'application/json'${apiKey ? `, 'X-Api-Key': '${apiKey}'` : ''} }${body ? `,\n  data: ${body}` : ''}\n})\n.then(response => console.log(response.data));`;

    case 'python':
      return `import requests\n\nurl = "${url}"\n${body ? `payload = ${body}\n` : ''}headers = {\n  "Content-Type": "application/json"${apiKey ? `,\n  "X-Api-Key": "${apiKey}"` : ''}\n}\n\nresponse = requests.request("${method}", url, headers=headers${body ? ', json=payload' : ''})\nprint(response.json())`;

    case 'delphi':
      return `// Uses REST.Client, REST.Types, REST.Response.Adapter\nvar\n  Client: TRESTClient;\n  Request: TRESTRequest;\n  Response: TRESTResponse;\nbegin\n  Client := TRESTClient.Create('${url}');\n  Request := TRESTRequest.Create(nil);\n  Response := TRESTResponse.Create(nil);\n  try\n    Request.Client := Client;\n    Request.Response := Response;\n    Request.Method := rm${method};\n${body ? `    Request.AddBody('${body.replace(/'/g, "''").replace(/\n/g, '')}', ctAPPLICATION_JSON);\n` : ''}${apiKey ? `    Request.AddParameter('X-Api-Key', '${apiKey}', pkHTTPHEADER, [poDoNotEncode]);\n` : ''}    Request.Execute;\n\n    if Response.StatusCode = 200 then\n      ShowMessage(Response.JSONText)\n    else\n      ShowMessage('Erro: ' + Response.StatusText);\n  finally\n    Response.Free;\n    Request.Free;\n    Client.Free;\n  end;\nend;`;

    case 'java': {
      const javaBody = body.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '');
      return `import java.net.URI;\nimport java.net.http.HttpClient;\nimport java.net.http.HttpRequest;\nimport java.net.http.HttpResponse;\n\nHttpClient client = HttpClient.newHttpClient();\nHttpRequest request = HttpRequest.newBuilder()\n    .uri(URI.create("${url}"))\n    .header("Content-Type", "application/json")${apiKey ? `\n    .header("X-Api-Key", "${apiKey}")` : ''}\n    .method("${method}", ${body ? `HttpRequest.BodyPublishers.ofString("${javaBody}")` : 'HttpRequest.BodyPublishers.noBody()'})\n    .build();\n\nHttpResponse<String> response = client.send(request, HttpResponse.BodyHandlers.ofString());\nSystem.out.println(response.body());`;
    }

    case 'php': {
      const phpBody = body.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, '');
      return `<?php\n\n$ch = curl_init();\ncurl_setopt($ch, CURLOPT_URL, "${url}");\ncurl_setopt($ch, CURLOPT_RETURNTRANSFER, true);\ncurl_setopt($ch, CURLOPT_CUSTOMREQUEST, "${method}");\n$headers = ["Content-Type: application/json"${apiKey ? `, "X-Api-Key: ${apiKey}"` : ''}];\ncurl_setopt($ch, CURLOPT_HTTPHEADER, $headers);\n${body ? `curl_setopt($ch, CURLOPT_POSTFIELDS, '${phpBody}');\n` : ''}\n$response = curl_exec($ch);\ncurl_close($ch);\n\necho $response;`;
    }

    case 'csharp': {
      const csharpBody = body.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '');
      return `using System.Net.Http;\nusing System.Text;\n\nvar client = new HttpClient();\nvar request = new HttpRequestMessage(new HttpMethod("${method}"), "${url}");${apiKey ? `\nrequest.Headers.Add("X-Api-Key", "${apiKey}");` : ''}${body ? `\nrequest.Content = new StringContent("${csharpBody}", Encoding.UTF8, "application/json");` : ''}\n\nvar response = await client.SendAsync(request);\nvar responseBody = await response.Content.ReadAsStringAsync();\nConsole.WriteLine(responseBody);`;
    }

    default:
      return '';
  }
}
