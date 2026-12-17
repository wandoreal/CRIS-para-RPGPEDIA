# CRIS → RPGpédia (Ordem Paranormal)

Extensão para o Google Chrome que copia as suas fichas de agente do [C.R.I.S.](https://crisordemparanormal.com) para
fichas de Ordem Paranormal na [RPGpédia](https://rpgpedia.com).

Ela importa nome, classe, origem, NEX, atributos, PV/SAN/PE/PD, defesa, perícias, habilidades, rituais, inventário,
ataques, textos do personagem e retrato. Antes de gravar, mostra uma prévia e salva um backup da ficha de destino.

**Neste guia:** [Baixar](#1-baixar) · [Instalar](#2-instalar) · [Usar](#3-usar) · [Opções](#opções-de-importação) ·
[Backups](#desfazer-uma-importação) · [Problemas comuns](#problemas-comuns) · [Limitações](#limitações) ·
[Para desenvolvedores](#para-desenvolvedores)

## 1. Baixar

Você precisa do Google Chrome 111 ou mais recente, num computador.

1. Na página deste repositório no GitHub, clique em **Code** (botão verde, na parte de cima) → **Download ZIP**.
2. Extraia o arquivo ZIP.
3. Deixe a pasta extraída num lugar fixo, como Documentos. O Chrome usa os arquivos dali: se você apagar ou mover a
   pasta, a extensão para de funcionar.

Se preferir usar o Git, clone o repositório.

## 2. Instalar

1. Digite `chrome://extensions` na barra de endereço do Chrome e aperte Enter.
2. Ligue o **Modo do desenvolvedor**, no canto superior direito.
3. Clique em **Carregar sem compactação**.
4. Escolha a pasta `extension`, que fica **dentro** da pasta que você extraiu.
5. Clique no ícone de quebra-cabeça do Chrome e fixe **CRIS → RPGpédia** na barra.

**Para atualizar:** baixe a versão nova, substitua os arquivos na mesma pasta e clique no botão de recarregar da
extensão em `chrome://extensions`. Não remova a extensão: isso apaga as fichas e os backups guardados nela.

## 3. Usar

São duas etapas: exportar do CRIS e importar na RPGpédia. **ENTRE NA SUA CONTA NOS 2 SITES ANTES DE COMEÇAR**.

### Etapa 1: exportar do CRIS

1. Abra qualquer página do [CRIS](https://crisordemparanormal.com) e clique no ícone da extensão.
2. Em **Minhas fichas no CRIS**, marque as fichas que quer levar. As privadas também aparecem.
3. Clique em **Exportar selecionadas** (ou **Exportar todas**). As fichas ficam guardadas na extensão.
4. Recomendado: clique em **Baixar backup .json** para ter uma cópia no computador, já que o CRIS vai fechar.

Para levar uma ficha só, abra a página do agente e clique em **Exportar ficha**.

### Etapa 2: importar na RPGpédia

#### Numa ficha nova

1. Abra qualquer página da [RPGpédia](https://rpgpedia.com) e clique no ícone da extensão.
2. Em **Ficha a importar**, escolha o personagem.
3. Em **Criar fichas novas na RPGpédia**, confira as opções e clique em **Criar ficha nova com "(nome)"**.

Para levar tudo de uma vez, use **Criar para todas as não importadas** e clique de novo para confirmar. Teste antes com
uma ficha só. Se houver um erro, a extensão para; clique outra vez para continuar com as que faltam.

#### Numa ficha que já existe

1. Abra a sua ficha de Ordem Paranormal na RPGpédia e clique no ícone da extensão.
2. Em **Ficha a importar**, escolha o personagem. Também dá para colar o link do agente no CRIS e clicar em **Buscar**.
3. Confira as [opções](#opções-de-importação) e clique em **Pré-visualizar importação**.
4. Leia a prévia. Ela mostra os valores atuais e os novos, o que será removido e o que vai precisar da sua atenção.
5. Clique em **Importar e salvar**.

> **Não feche a janela da extensão nem clique fora dela até terminar.** A página recarrega sozinha para conferir o
> resultado.

### Depois de importar

Confira a ficha e complete o que não vem do CRIS:

- a **trilha**;
- as **descrições** de habilidades, rituais e itens, se a opção de copiá-las estava desligada;
- a **penalidade de carga** das proteções e a **quantidade ou duração** das munições.

## Opções de importação

A extensão lembra da sua última escolha.

| Opção | O que faz | Padrão |
|---|---|---|
| Substituir habilidades, rituais, itens e ataques | Troca as listas da ficha pelas do CRIS | Ligada |
| Anexar às listas existentes | Mantém as listas da ficha e acrescenta as do CRIS | Desligada |
| Manter "Ataque Desarmado" | Não remove esse ataque ao substituir as listas | Ligada |
| Ajustar PV/SAN/PE/PD máximos | Deixa os totais iguais aos do CRIS | Ligada |
| Ajustar esquiva/bloqueio | Deixa os valores iguais aos do CRIS | Ligada |
| Enviar imagens próprias | Envia para a RPGpédia o retrato e as imagens que você colocou em rituais e itens | Ligada |
| Copiar descrições | Copia os textos de habilidades, rituais e itens | **Desligada** |

Ao copiar textos, a formatação é convertida: negrito vira `*negrito*`, itálico vira `_itálico_`, listas usam `- ` e links
ficam só com o texto. Isso vale também para a história e as anotações do personagem, que são sempre importadas.

> Importar de novo no modo "Substituir" recria as listas e apaga as descrições que você colou à mão.

## Desfazer uma importação

Antes de importar numa ficha que já existe, a extensão salva um backup dela. Para voltar atrás:

1. Abra a ficha na RPGpédia e clique no ícone da extensão.
2. Em **Backups desta ficha**, clique em **Restaurar** e confirme com um segundo clique.

A extensão guarda os 20 backups mais recentes, só neste navegador.

## Gerenciar as fichas guardadas

- **Baixar .json** salva a ficha escolhida no computador. **Carregar .json** aceita essa ficha ou um backup com várias.
- **Remover** tira a ficha escolhida da extensão. Em **Gerenciar fichas guardadas** dá para remover as já importadas ou
  todas. Nada muda no CRIS nem na RPGpédia.
- As fichas já importadas ficam marcadas, para você não criar cópias sem querer.

## Problemas comuns

| Problema | O que fazer |
|---|---|
| As fichas do CRIS não aparecem | Entre na sua conta do CRIS, recarregue a página e clique em **Atualizar** |
| Uma ficha privada não carrega pelo link | Deixe uma aba do CRIS aberta, com a sua conta, e tente de novo |
| A extensão não reconhece a ficha da RPGpédia | Confira se você está logado e se a ficha é sua, e recarregue a página |
| **Pré-visualizar importação** está desativado | Veja a mensagem abaixo do botão; ela diz o que falta |
| A janela fechou durante a importação | Abra a extensão na mesma ficha: ela mostra em que etapa parou. Confira a ficha e importe de novo se precisar |
| Uma imagem não foi enviada | A ficha fica com a imagem padrão; adicione a sua pela RPGpédia |
| O Chrome não aceita a pasta ao instalar | Escolha a pasta `extension`, que contém o arquivo `manifest.json` |

## Privacidade

A extensão não tem servidor próprio. As fichas, os backups e o histórico ficam no seu navegador, e os dados importados vão
só para a sua conta da RPGpédia. Para ler as suas fichas, ela usa a sessão já aberta no CRIS; o acesso não é gravado e só
é enviado ao banco de dados do próprio CRIS.

## Para desenvolvedores

Extensão Manifest V3 em JavaScript, sem dependências nem etapa de build. Para rodar os testes (Node 20 ou mais recente):

```sh
npm test
```

```
extension/
  manifest.json
  src/popup/                    interface: exportar, prévia, importar, backups
  src/cris/firestore.js         leitura das fichas do CRIS e formato do backup
  src/cris/session.js           lê a sessão na aba do CRIS
  src/mapper/crisToRpgpedia.js  função pura: ficha do CRIS + ficha atual + opções → alterações e avisos
  src/mapper/tables.js          classes, origens, patentes e fórmulas
  src/mapper/text.js            converte HTML em texto com marcação simples
  src/mapper/diff.js            prévia "atual → depois"
  src/mapper/verify.js          conferência depois de recarregar
  src/rpgpedia/pageAction.js    roda na página da RPGpédia: lê, cria, envia imagens, grava e restaura
test/                           testes e fichas de exemplo
```

A gravação usa as funções da própria página da RPGpédia (`saveSheet()`, envio de imagens e criação de personagem). A
extensão não escreve direto no banco de dados.

<details>
<summary>Mapeamento dos campos</summary>

| CRIS | RPGpédia | Observação |
|---|---|---|
| `name`, `player`, `prestigePoints` | `characterName`, `playerName`, `prestigio` | |
| `patent` ("Recruta") | `patent` (id: `recruta`, `agenteEspecial`…) | O rótulo aparece como "Sem Patente". |
| `nex` "5%" | `nexValue` 5 **e** `level` 1 | A tela mostra NEX = `min(99, level*5)` (regra `nexAndXp` desligada), então o que vale é o `level`. 99% → nível 20. |
| `className` | `classe` (`combatente`/`especialista`/`ocultista`/`sobrevivente`/`mundano`) + `progression` da classe | A troca de classe pelo store não atualiza a progressão. |
| `backgroundName` | `origem` (slug com hífen, ex. `teorico-da-conspiracao`) | Lista completa em `tables.js`. |
| trilha | — | O CRIS não guarda trilha. Na RPGpédia, `trilha` é texto livre; fica como está e gera um aviso. |
| `attributes.str/dex/int/pre/con` | `atributos.for/agi/int/pre/vig` | |
| `maxPv/maxSan/maxPe/maxPd` | `progression.*Outros` | O total é `base + atrib + (nível-1)·(porNível + atrib) + outros`. A diferença para o CRIS vai para "outros". |
| `currentPv/San/Pe/Pd` | `stats.*Atual` | Limitado ao máximo (o CRIS permite PE 9/4). |
| `deathMarks`, `madnessMarks`, `deathMode`, `madnessMode` | `stats.marcadoresDe*`, `isMorrendo`, `isEnlouquecendo` | |
| `isPdOn` | `rules.withoutSanity` | |
| `skills[].trainingDegree` / `otherBonus` | `pericias[].trainingLevel` (mesma escala 0/5/10/15) / `bonus` | Casadas pelo nome normalizado (28/28). |
| `evade`, `block` | `combatStats.esquiva`, `bloqueio` (bônus) | RPGpédia: Defesa = 10+AGI+proteções equipadas+`defesaBonus`; Bloqueio = Fortitude+`bloqueio`; Esquiva = Reflexos+`esquiva`+Defesa. O bônus recebe a diferença para chegar ao valor do CRIS (ex.: bloqueio 4). |
| `bonusDefense`, `protectionDefense` | `defesaBonus` | Somado com a parte da proteção que não vier de item equipado. |
| `movement`, `currentProtection`, `peTurn` | `deslocamento` (string), `protecao`, `peTurno*` | |
| `resistances`, `resistencias{}`, `imunidades[]`, `vulnerabilidades[]` | `combatStats.resistencia` (texto) | |
| `proficiencies` | `proficiencias` | |
| `powers[]` | `habilidades[]` `{id, name, description}` | `description` só com "Copiar descrições". Automações descartadas (com aviso). |
| `rituals[]` | `rituais[]` | Sempre personalizados (`circulo`, `elemento` minúsculo, `execucao`, `alcance`, `alvo`, `duracao`, `resistencia`, `rollNormal/Discente/Verdadeiro`), sem `originalId`. `description` só com "Copiar descrições". |
| `inventory[]` | `inventario[]` | Sempre item personalizado, com os valores do CRIS. `description` só com "Copiar descrições". Penalidade de carga e quantidade/cenas de munição não são importadas (com aviso). `weapon/protection/ammunition`; `misc` e `cursedItem` viram `general`. Categoria "0"/"I"… → 0–4. `margem = 21 − criticalRange`. |
| armas do inventário + `attacks[]` | `ataques[]` | Para cada arma, gera o mesmo ataque que o botão "Enviar para o combate" da RPGpédia (corpo a corpo: Luta/FOR; senão: Pontaria/AGI). Ataques avulsos do CRIS com o mesmo nome de uma arma não são duplicados. |
| `itemsLimit` | `limitItems` | Na RPGpédia, é um extra somado ao limite da patente. |
| `maxLoad` | `cargaExtra` | Carga base = 5·FOR (2 se FOR 0). |
| `description.personal/physical/goal/history` | `investigation[pessoal].fields` + `about` | |
| `description.anotation` | página "Anotações" em `investigation` | Reaproveitada se você importar de novo. |
| `sheetPictureURL`, `pictureURL` | `profilePictureURL`, `icon` | Enviadas ao servidor da RPGpédia. |

Não são alterados: `id`, `uid`, `kitId`, `campaignId`, `createdAt`, `trilha`, `dt`, customização, privacidade, rolagens,
condições e regras não citadas.

</details>
