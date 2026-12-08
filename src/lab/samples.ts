/** The same note in both editors' HTML, so they start equal. */

const LONG =
  'The broker said two wholesalers in Nagpur want the 25 kg bags again, but only if the grain length stays the ' +
  'same as the last lot. Check the last three samples against the price list before calling him back, and note ' +
  'anything that changed in the polish or the broken count.';

/** Software Mansion's editor (its own HTML: checkbox lists are ul data-type="checkbox"). */
export const NATIVE_SAMPLE = `<html>
<h2>Plant visit, Thursday</h2>
<p>Leave by 8:15. Take the new moisture readings and the broker’s sample bags.</p>
<ul data-type="checkbox">
<li checked="checked">Call the transporter</li>
<li>Check the dryer temperature log</li>
<li>Photos of the bag stacks for the insurance file</li>
</ul>
<p>Ask the plant manager:</p>
<ol>
<li>Why did broken % go up last week?</li>
<li>When does the new sorter arrive?</li>
</ol>
<blockquote><p>Price only matters if the sample matches.</p></blockquote>
<p>${LONG}</p>
</html>`;

/** TipTap in the web editor (task lists are ul data-type="taskList" with taskItem rows). */
export const WEB_SAMPLE = `<h2>Plant visit, Thursday</h2>
<p>Leave by 8:15. Take the new moisture readings and the broker’s sample bags.</p>
<ul data-type="taskList">
<li data-type="taskItem" data-checked="true"><p>Call the transporter</p></li>
<li data-type="taskItem" data-checked="false"><p>Check the dryer temperature log</p></li>
<li data-type="taskItem" data-checked="false"><p>Photos of the bag stacks for the insurance file</p></li>
</ul>
<p>Ask the plant manager:</p>
<ol>
<li><p>Why did broken % go up last week?</p></li>
<li><p>When does the new sorter arrive?</p></li>
</ol>
<blockquote><p>Price only matters if the sample matches.</p></blockquote>
<p>${LONG}</p>`;
