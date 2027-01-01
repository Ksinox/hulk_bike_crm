import { createServer } from "node:http";
const chats = [
  { id: "demo", users: [{ id: 42, name: "Покупатель" }], updated: 1735689600 },
];
const messages = [
  {
    id: "test1",
    author_id: 42,
    direction: "in",
    type: "text",
    content: { text: "Есть свободные скутеры?" },
    created: 1735689600,
    is_read: false,
  },
];
createServer((req, res) => {
  if (req.url === "/") {
    res.setHeader("content-type", "text/html;charset=utf-8");
    return res.end(
      '<title>hb-inbox-lab</title><pre></pre><script>fetch("/messenger/v2/accounts/1/chats").then(r=>r.json()).then(async ({chats})=>{for(let c of chats){let messages=await fetch("/messenger/v3/accounts/1/chats/"+c.id+"/messages/").then(r=>r.json());document.querySelector("pre").textContent+=JSON.stringify({c,messages})}})</script>',
    );
  }
  res.setHeader("content-type", "application/json");
  if (req.url === "/messenger/v2/accounts/1/chats")
    return res.end(JSON.stringify({ chats }));
  if (req.url === "/messenger/v3/accounts/1/chats/demo/messages/")
    return res.end(JSON.stringify(messages));
  res.writeHead(404).end("{}");
}).listen(19876, "127.0.0.1");
