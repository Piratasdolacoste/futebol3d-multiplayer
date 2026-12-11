# Futebol 3D — multiplayer autoritativo (até 8 jogadores)

Esta versão troca o PeerJS/P2P por um servidor Node.js com WebSocket. O servidor controla a simulação compartilhada: movimento, stamina, ações, posse, bola, colisões, gols e cronômetro. O navegador envia controles e interpola os estados recebidos para renderizar a partida.

## Rodar no Windows

1. Instale o Node.js 18 ou mais recente.
2. Extraia esta pasta.
3. Abra o terminal dentro da pasta `futebol3d-multiplayer`.
4. Execute:

```bash
npm install
npm start
```

5. Abra `http://localhost:3000` no navegador.
6. Clique em **Criar sala multiplayer**. Em outra janela, aba anônima ou outro computador, abra o mesmo endereço e informe o código da sala.
7. A partida começa automaticamente quando entra o segundo jogador. Até 8 pessoas podem entrar na mesma sala.

Para testar em dois computadores na mesma rede, os dois devem abrir `http://IP-DO-PC-QUE-RODA-O-SERVIDOR:3000` (libere a porta 3000 no Firewall do Windows, se necessário).

## Publicar no Render

Crie um Web Service apontando para esta pasta/repositório:

- **Build Command:** `npm install`
- **Start Command:** `npm start`
- **Runtime:** Node

O servidor usa automaticamente a variável `PORT` fornecida pelo Render e atende HTTP e WebSocket no mesmo endereço. Não publique apenas o `index.html` em hospedagem estática: o multiplayer precisa que o processo Node fique ativo.

## O que está implementado

- Salas com código de 5 caracteres.
- Limite de 8 conexões por sala.
- Equipes azul e vermelha, balanceadas automaticamente.
- Início automático com pelo menos 2 jogadores.
- Simulação do servidor a 60 atualizações por segundo.
- Estado compartilhado enviado a 20 atualizações por segundo.
- Movimento, corrida/stamina, chute carregado, cavada, passe, bote, carrinho, posse, física básica da bola, gols e cronômetro no servidor.
- Endpoint `GET /health` para verificar se o servidor está ativo.
- Modo solo contra CPU preservado no cliente.

## Limitações desta primeira versão

- Não há autenticação, persistência, matchmaking público ou proteção anti-cheat avançada.
- Se o servidor reiniciar, as salas são encerradas.
- A simulação usa física arcade simplificada; não é uma replicação física determinística do Three.js.
- A interpolação reduz trancos, mas ainda não há previsão local/rollback. Em conexões com latência alta pode haver atraso perceptível nos controles.
- A partida termina após 2 minutos; para iniciar outra, crie uma nova sala.
