# Confronto entre os boletins do CMInd e do TSE em 2026

**Resultado em 14 de dezembro de 2026.** Os boletins de urna das 68 seções conferidas no segundo turno presidencial coincidiram nos seis campos comparados. Foram localizados os 68 BUs oficiais. As 408 comparações de campos tiveram diferença zero.

[Relatório no portal](https://juniornarciso26.github.io/conferencia-eleicao-26Br-/relatorio-confronto-cmind-tse-2026.html)

## Resultados do segundo turno

| Campo | CMInd | TSE |
| --- | ---: | ---: |
| Comparecimento | 18.096 | 18.096 |
| Votos no 13 | 6.916 | 6.916 |
| Votos no 22 | 10.647 | 10.647 |
| Brancos | 170 | 170 |
| Nulos | 363 | 363 |
| Votos válidos | 17.563 | 17.563 |

A amostra abrange SP (42 seções), SC (8), AL (7), RS (5), RN (3), DF (2) e MG (1). Das 120 entradas consultadas no CMInd, 49 estavam fora do recorte e 3 ficaram sem QR verificável ou confirmação do escopo. As 68 seções incluídas eram distintas.

## Eleitores aptos e comparecimento entre turnos

| Indicador | Primeiro turno | Segundo turno | Variação |
| --- | ---: | ---: | ---: |
| Eleitores aptos | 22.101 | 22.104 | +3 |
| Aptos originalmente vinculados às seções | 22.016 | 22.016 | 0 |
| Aptos temporários | 85 | 88 | +3 |
| Comparecimento | 17.509 | 18.096 | +587 |
| Abstenções | 4.592 | 4.008 | −584 |
| Taxa de comparecimento | 79,22% | 81,87% | +2,64 p.p. |

O comparecimento aumentou em 63 seções, diminuiu em 3 e ficou igual em 2. O número de aptos aumentou em 10 seções, diminuiu em 7 e ficou igual em 51. A diferença de 587 comparecimentos mede a variação **entre turnos**. O confronto entre fontes no **mesmo segundo turno** deu 18.096 comparecimentos em ambas.

## Método

1. Consultamos a API pública do CMInd em modo oficial e reprocessamos o texto bruto dos QR Codes. Para as seções incluídas, conferimos a cadeia SHA-512, a eleição 6258, o turno, a identidade da seção e a coerência das somas do cargo de presidente.
2. Baixamos do TSE os arquivos do segundo turno das sete UFs e conferimos seu SHA-512 contra os valores publicados. Selecionamos o cargo de presidente na eleição 6258 e juntamos os registros por UF, código do município, zona e seção. Os votos válidos do TSE foram calculados pela soma dos votos nominais.
3. Comparamos os seis campos em cada seção antes de somar a amostra. A diferença registrada no CSV é CMInd menos TSE.
4. Para comparar os turnos, lemos os BUs oficiais individuais das mesmas seções nas eleições presidenciais 6257 e 6258. Extraímos aptos, aptos originalmente vinculados, aptos temporários e comparecimento. As abstenções são aptos menos comparecimento. A taxa usa a soma de comparecimentos dividida pela soma de aptos. A diferença de taxas foi calculada antes de arredondar os valores exibidos.

## Dados para conferência

- [CMInd × TSE no segundo turno](../site/dados/auditoria/2026/cmind-tse-segundo-turno.csv) contém uma linha por seção, valores pareados, diferenças, o identificador e link do CMInd, o hash do último bloco QR e a URL e SHA-512 do arquivo do TSE.
- [Primeiro × segundo turno](../site/dados/auditoria/2026/primeiro-e-segundo-turno.csv) contém uma linha por seção, aptos e comparecimento de cada turno, diferenças e URLs dos dois BUs oficiais.
- Os CSVs usam UTF-8 e ponto e vírgula. Ao importar, trate código do município, zona e seção como texto para preservar zeros à esquerda.

## Alcance da conclusão

A concordância numérica seção por seção é evidência contrária à hipótese de que os totais divulgados pelo TSE para essas seções tenham sido alterados em relação aos BUs coletados pelo CMInd. A amostra resulta dos registros disponíveis no CMInd que atenderam aos critérios da análise. A conclusão se restringe a esse recorte. A autenticação das assinaturas das urnas e a recontagem do Registro Digital do Voto ficaram fora deste confronto.

## Fontes

- [Boletins de Urna de 2026 no Portal de Dados Abertos do TSE](https://dadosabertos.tse.jus.br/dataset/resultados-2026-boletim-de-urna)
- [Documentação do TSE sobre a divulgação dos arquivos de urna](https://www.tse.jus.br/eleicoes/informacoes-tecnicas-sobre-a-divulgacao-de-resultados)
- [Auditoria pública da Totalização Paralela do CMInd](https://totalizacaoparalela.com.br/app/auditoria.html)
