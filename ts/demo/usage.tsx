import { useEffect, useRef, type ReactNode } from 'react';
import pageCss from './samples/page.css?raw';
import pageSample from './samples/page.ts?raw';
import { useMessages } from './language.js';
import { Hello } from './samples/react.js';
import reactSample from './samples/react.tsx?raw';
import { mount } from './samples/vanilla.js';
import vanillaSample from './samples/vanilla.ts?raw';
import { Code, More, Rich } from './ui.js';

/*
 * How to use the library: the code on show is the code that runs. Each sample is a file of
 * `samples/`, type-checked with the rest of the page, imported once to run beside its own text
 * (`?raw`), so a sample cannot name an API that does not exist. The samples are English in both of
 * the page's languages; the text around them is the dictionary's.
 */

const INSTALL = `
git submodule add https://github.com/juliopx/mind-faces
pnpm add ./mind-faces/ts
`;


function Vanilla() {
  const box = useRef<HTMLSpanElement>(null);
  useEffect(() => (box.current ? mount(box.current) : undefined), []);
  return <span ref={box} className="face face-lg" aria-hidden="true" />;
}

function Step({ title, lead, children }: { title: string; lead: string; children: ReactNode }) {
  return (
    <li className="step">
      <div className="step-copy">
        <h3>{title}</h3>
        <p className="lead"><Rich text={lead} /></p>
      </div>
      <div className="step-body">{children}</div>
    </li>
  );
}

export function Usage() {
  const t = useMessages();
  const text = t.usage;
  return (
    <section className="band" id="uso" aria-labelledby="uso-title">
      <header className="section-head">
        <h2 id="uso-title">{text.title}</h2>
        <p className="lead">{text.lead}</p>
      </header>
      <ol className="steps">
        <Step title={text.bring.title} lead={text.bring.lead}>
          <Code code={INSTALL} language="sh" title={text.bring.code} />
        </Step>
        <Step title={text.react.title} lead={text.react.lead}>
          <Code code={reactSample} language="ts" title="Hello.tsx" />
          <p className="result"><Hello /><span>{text.result}</span></p>
          <More label={text.react.props}>
            <dl className="props">
              {Object.entries(text.props).map(([name, what]) => <div key={name}><dt><code>{name}</code></dt><dd>{what}</dd></div>)}
            </dl>
          </More>
        </Step>
        <Step title={text.vanilla.title} lead={text.vanilla.lead}>
          <Code code={vanillaSample} language="ts" title="face.ts" />
          <p className="result"><Vanilla /><span>{text.result}</span></p>
        </Step>
        <Step title={text.tell.title} lead={text.tell.lead}>
          <Code code={pageSample} language="ts" title="page.ts" />
        </Step>
        <Step title={text.page.title} lead={text.page.lead}>
          <Code code={pageCss} language="css" title="page.css" />
        </Step>
      </ol>
    </section>
  );
}
