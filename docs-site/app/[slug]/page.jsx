import { notFound } from 'next/navigation';
import { Article } from '../../components/article.jsx';
import { articlePath } from '../../lib/sections.mjs';
import { getArticle,siteOrigin } from '../../lib/server.mjs';

export async function generateMetadata({params}) {
  const {slug} = await params;
  const result = await getArticle(slug);
  if (!result.page || !result.article) return {title:'Documentation unavailable',robots:{index:false,follow:false}};
  const {title,description} = result.page;
  const path = articlePath(slug);
  return {
    title,description:description || `${title} in the Outsyd documentation.`,
    alternates:siteOrigin ? {canonical:path} : undefined,
    openGraph:{type:'article',title:`${title} | Outsyd Docs`,description,...(siteOrigin && {url:path})},
  };
}

export default async function ArticlePage({params}) {
  const {slug} = await params;
  const {page,pages,article,state} = await getArticle(slug);
  if (state==='unavailable') throw new Error('DOCS_UNAVAILABLE');
  if (!page || !article) notFound();
  return <Article page={page} pages={pages} article={article}/>;
}
