# Futebol 3D online (servidor para o Render)

Arquivos:
- `server.js` — servidor web + WebSocket (salas de 2 jogadores)
- `game.js` — regras e simulação da partida (rodam no servidor)
- `public/index.html` — o jogo (tela, câmera, teclas); o servidor entrega esse arquivo
- `package.json` — dependência única: `ws`

## Testar no seu computador
1. Instale o Node.js (versão 18 ou mais nova).
2. Nesta pasta, rode: `npm install` e depois `npm start`.
3. Abra http://localhost:3000 em duas abas e crie/entre na sala.

## Colocar no Render (gratuito)
1. Crie um repositório no GitHub e envie estes arquivos (sem a pasta `node_modules`).
2. No Render: **New → Web Service** e escolha o repositório.
3. Configure: Runtime **Node**, Build Command `npm install`, Start Command `npm start`, Instance Type **Free**.
4. (Opcional) Em Health Check Path, use `/health`.
5. Quando terminar o deploy, abra o link `https://SEU-NOME.onrender.com`, crie uma sala e mande o link com o código para o amigo.

## Observações
- No plano gratuito, o Render desliga o serviço após cerca de 15 minutos sem tráfego. A primeira pessoa que abrir o link depois disso espera cerca de 1 minuto.
- A partida roda no servidor, então o computador de quem criou a sala não influencia mais.
- O jogo contra o computador continua funcionando e roda só no navegador.
- Esta versão inclui os gráficos novos (estádio, jogadores com pernas e braços), as 3 câmeras (tecla V, mouse travado nas câmeras 2 e 3) e o botão de qualidade.

## Atualizando um site que já está no Render
Substitua `server.js`, `game.js` e `public/index.html` no repositório do GitHub. O Render faz o deploy sozinho (ou use **Manual Deploy → Deploy latest commit**). Depois abra o site e aperte Ctrl+F5 para limpar o cache.
