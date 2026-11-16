<?php
declare(strict_types=1);
require_once __DIR__ . '/../includes/layout.php';

layout_header('Pagina niet gevonden', '', '', 'Pagina niet gevonden');
?>
<p class="empty">Deze pagina bestaat niet. <a href="/?page=planning">Terug naar de planning</a>.</p>
<?php layout_footer(); ?>
