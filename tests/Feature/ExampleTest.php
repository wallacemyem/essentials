<?php

namespace Tests\Feature;

use Tests\TestCase;

class ExampleTest extends TestCase
{
    /**
     * Guests are sent to the login page.
     */
    public function testGuestIsRedirectedToLogin()
    {
        $this->get('/')->assertRedirect('/login');
    }

    /**
     * The login page renders.
     */
    public function testLoginPageRenders()
    {
        $this->get('/login')->assertOk();
    }
}
