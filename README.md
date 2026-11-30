# buscas-grafo

Mod do Claude Code que mostra, em grafo, o caminho que o Claude seguiu em cada prompt: os arquivos do computador e as páginas da web que ele buscou e abriu.

- Cada prompt vira uma linha (o mais novo primeiro). Ao abrir, aparecem **Computador** (ferrugem) e **Web** (azul), cada um com seu grafo.
- Círculo vazio = o prompt. Ponto claro = a busca. Ponto cheio = o arquivo ou página aberta. Tamanho = quantas vezes foi consultado.
- O número ao lado de cada ponto é a ordem da consulta; "↪ outro caminho" marca quando o próximo ponto não saiu do anterior.
- Por prompt: **Somente arquivos** (esconde as buscas) e o filtro **Tudo / Computador / Web**.
- **⤢ Ampliar**: grafo grande com zoom, setas, Ver tudo, Centralizar, minimapa e arrastar com o mouse (só no desktop).
- Abre pelo botão **Buscas**, acima do prompt, ou pelo comando `/buscas`.

O terminal não desenha grafos: lá aparece só a lista com a ordem das consultas.

## Instalar

No prompt de uma sessão de terminal:

```
/plugin install buscas-grafo --marketplace joaovvasco/buscas-grafo
```

De um shell:

```
claude plugin install buscas-grafo --marketplace joaovvasco/buscas-grafo
```

No app desktop, onde `/plugin` não roda: clique em **+** ao lado da caixa de prompt, depois **Plugins**, **Add marketplace** com `joaovvasco/buscas-grafo`, e **Add plugin**.

O repositório é privado. A máquina precisa ter uma credencial git para o github.com, por exemplo `gh auth login` seguido de `gh auth setup-git`; a instalação não pede senha.

Em sessões já abertas, rode `/reload-plugins` ou reinicie.
