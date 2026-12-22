import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './estilo/estilo.ts';
import { App } from './App.tsx';
import {
  api,
  avisoDeMudanca,
  guardaDoConvite,
  guardaDoDescadastro,
  iniciarSessao,
  sessaoConta,
  sessaoConversa,
  sessaoEspaco,
  sessaoModo,
  sessaoOrientacao,
} from './sessao/instancias.ts';

const raiz = document.getElementById('raiz');
if (raiz === null) {
  throw new Error('Elemento #raiz ausente no index.html');
}

void iniciarSessao();

createRoot(raiz).render(
  <StrictMode>
    <App
      sessao={{
        api,
        espaco: sessaoEspaco,
        modo: sessaoModo,
        conta: sessaoConta,
        convite: guardaDoConvite,
        descadastro: guardaDoDescadastro,
        conversa: sessaoConversa,
        mudancas: avisoDeMudanca,
        orientacao: sessaoOrientacao,
      }}
    />
  </StrictMode>,
);
