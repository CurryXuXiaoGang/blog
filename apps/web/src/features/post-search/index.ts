// SearchForm is not here: a page loads every client component its imports reach, used or not, and
// the article page takes RelatedPosts from here. Pages import the form from its own file.
export { default as RelatedPosts } from './RelatedPosts'
export { default as SearchResults, MOST_RESULTS } from './SearchResults'
