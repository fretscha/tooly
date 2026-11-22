// Every freeze, size and amplification shape the two reviews of task 14 found or tried, as functions so that none is
// built until a test asks for it. They are HTML for the clipboard: the editor must never parse any of it. Shapes of
// the form recon_k_m made a browser's parser create k x m elements from k + m tags (formatting elements reopened after
// each paragraph); tpl_ shapes put the same inside a template; mb_ shapes are a megabyte of one construct.
export const FREEZE_PASTES: Record<string, () => string> = {
  recon_k100_m100: () =>
    '<p>' + Array.from({ length: 100 }, (_, i) => `<b x${String(i)}>`).join('') + '<p>x'.repeat(100),
  recon_k300_m300: () =>
    '<p>' + Array.from({ length: 300 }, (_, i) => `<b x${String(i)}>`).join('') + '<p>x'.repeat(300),
  recon_sameattr_k1000_m1000: () => '<p>' + '<b>'.repeat(1000) + '<p>x'.repeat(1000),
  adopt_a_div_2000: () => '<a><div>'.repeat(2000),
  adopt_b_p_4000: () => '<b><p>'.repeat(4000),
  adopt_a_div_8000: () => '<a><div>'.repeat(8000),
  adopt_bi_div: () => '<b><i><div>'.repeat(5000),
  endp_16000: () => '</p>'.repeat(16000),
  table_b_8000: () => '<table>' + '<b>x'.repeat(8000),
  select_opt: () => '<select>' + '<option>'.repeat(15999),
  template_div: () => '<template>' + '<div>'.repeat(15999),
  comments_text_p: () => '<p>' + 'a<!---->'.repeat(125000),
  bogus_text_p: () => '<p>' + 'a<!>'.repeat(250000),
  text_1mb: () => 'a\n'.repeat(500000),
  pre_lines: () => '<pre>' + 'a\n'.repeat(499990),
  attrs_distinct: () => '<p ' + Array.from({ length: 110000 }, (_, i) => `a${String(i)}`).join(' ') + '>x',
  attrs_dup: () => '<p ' + 'a '.repeat(499000) + '>x',
  amp_runs: () => '<p>' + '&amp;'.repeat(199000),
  nul_1mb: () => '<p>' + '\u0000'.repeat(999000),
  recon_k500_m500: () =>
    '<p>' + Array.from({ length: 500 }, (_, i) => `<b x${String(i)}>`).join('') + '<p>x'.repeat(500),
  recon_k1000_m1000: () =>
    '<p>' + Array.from({ length: 1000 }, (_, i) => `<b x${String(i)}>`).join('') + '<p>x'.repeat(1000),
  recon_k2000_m2000: () =>
    '<p>' + Array.from({ length: 2000 }, (_, i) => `<b x${String(i)}>`).join('') + '<p>x'.repeat(2000),
  recon_k3000_m3000: () =>
    '<p>' + Array.from({ length: 3000 }, (_, i) => `<b x${String(i)}>`).join('') + '<p>x'.repeat(3000),
  tpl_recon_k1000_m1000: () =>
    '<template><p>' + Array.from({ length: 1000 }, (_, i) => `<b x${String(i)}>`).join('') + '<p>x'.repeat(1000),
  tpl_recon_k2000_m2000: () =>
    '<template><p>' + Array.from({ length: 2000 }, (_, i) => `<b x${String(i)}>`).join('') + '<p>x'.repeat(2000),
  tpl_a_div_7999: () => '<template>' + '<a><div>'.repeat(7999),
  div_16000: () => '<div>'.repeat(16000),
  tpl_recon_k4000_m4000: () =>
    '<template><p>' + Array.from({ length: 4000 }, (_, i) => `<b x${String(i)}>`).join('') + '<p>x'.repeat(4000),
  recon_k5000_m5000: () =>
    '<p>' + Array.from({ length: 5000 }, (_, i) => `<b x${String(i)}>`).join('') + '<p>x'.repeat(5000),
  tpl_recon_k5000_m5000: () =>
    '<template><p>' + Array.from({ length: 5000 }, (_, i) => `<b x${String(i)}>`).join('') + '<p>x'.repeat(5000),
  recon_k7999_m8000: () =>
    '<p>' + Array.from({ length: 7999 }, (_, i) => `<b x${String(i)}>`).join('') + '<p>x'.repeat(8000),
  tpl_recon_k7998_m8000: () =>
    '<template><p>' + Array.from({ length: 7998 }, (_, i) => `<b x${String(i)}>`).join('') + '<p>x'.repeat(8000),
  mb_div_tags_refused: () => '<div>'.repeat(200000),
  mb_endtags_refused: () => '</x>'.repeat(250000),
  mb_style_pairs_refused: () => '<style></style>'.repeat(66665),
  mb_lt_runs: () => '<'.repeat(999999),
  mb_lt_bang_runs: () => '<!'.repeat(499999),
  mb_short_comments: () => '<!-->'.repeat(199999),
  mb_bogus_comments_text: () => '<p>' + 'a<!>'.repeat(249000),
  mb_comments_text: () => '<p>' + 'a<!---->'.repeat(124000),
  mb_open_comment_dashes: () => '<!--' + '-!'.repeat(499000),
  mb_style_raw_fake_ends: () => '<style>' + '</stylex'.repeat(124000),
  mb_style_unterminated_attr: () => '<p style="' + 'a'.repeat(999000),
  mb_attrs_dup_style: () => '<p ' + 'style=a '.repeat(124000) + '>x',
  mb_text_lines: () => 'a\n'.repeat(499999),
  mb_text_words: () => 'ab '.repeat(333333),
  max_p_8000: () => '<p>a</p>'.repeat(8000),
  max_br_16000: () => '<p>' + 'a<br>'.repeat(15999),
  max_li_16000: () => '<ul>' + '<li>a'.repeat(15999),
  max_marks_16000: () => '<p>' + '<b>a</b>'.repeat(7999),
  max_table_cells: () => '<table>' + '<td>a'.repeat(15999),
  max_bq_250: () => '<blockquote>'.repeat(250) + 'x',
  c_short_10k: () => '<!-->'.repeat(10000),
  c_short_20k: () => '<!-->'.repeat(20000),
  c_short_40k: () => '<!-->'.repeat(40000),
  c_full_40k: () => '<!---->'.repeat(40000),
  c_bang_40k: () => '<!>'.repeat(40000),
  c_pi_40k: () => '<?>'.repeat(40000),
  c_inp_40k: () => '<p>' + '<!---->'.repeat(40000),
  c_text_between_40k: () => 'a<!---->'.repeat(40000),
  commentBypassDivs: () => '<!-->' + '<div>'.repeat(150_000) + 'deep-->',
  unmatchedEndDivs: () => '<div></x>'.repeat(100_000) + 'deep',
  slashDivs: () => '<div/>'.repeat(150_000) + 'deep',
  rtNest: () => '<rt>'.repeat(200_000) + 'deep',
  slashUlLi: () => '<ul/><li/>'.repeat(20_000) + 'deep',
  nestedLists: () => '<ul><li>'.repeat(20_000) + 'deep' + '</li></ul>'.repeat(20_000),
  stylePairs: () => '<style></style>'.repeat(66_665),
};
